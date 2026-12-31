import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { APP_CONFIG, CREDIT_TX_TYPES } from '../config/appConfig';
import { getLocalIsoDate, toDateSafe } from '../features/credits/creditUtils';

export const UTF8_BOM = '\uFEFF';

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Escapes a single CSV cell per RFC-4180 so commas, quotes, and newlines never corrupt rows.
 */
export function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds a UTF-8 with BOM CSV string so Arabic headers & names open cleanly in Excel & Google Sheets.
 */
export function buildCsvContent(headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `${UTF8_BOM}${lines.join('\r\n')}`;
}

function formatDateCell(value) {
  const dt = toDateSafe(value);
  if (!dt) return '';
  return dt.toLocaleString('fr-DZ');
}

/**
 * Generates CSV content & filename for one of the 5 Owner reports.
 */
export function generateReportCsv({
  reportType,
  customers = [],
  transactions = [],
  invoices = [],
  expenses = [],
  shiftClosings = [],
}) {
  const today = getLocalIsoDate(new Date());

  if (reportType === 'credits') {
    const headers = ['الاسم الكامل', 'الهاتف', 'الرصيد الحالي (دج)', 'سقف الكريدي (دج)', 'موعد التسديد', 'ملاحظات'];
    const rows = customers.map((c) => [
      c.fullName || c.customerName || '',
      c.phone || '',
      Number(c.currentBalance) || 0,
      Number(c.creditLimit) || APP_CONFIG.DEFAULT_CREDIT_LIMIT,
      c.nextDueDate || '',
      c.notes || '',
    ]);
    return {
      filename: `credits-${today}.csv`,
      title: `دفتر الكريدي - ${APP_CONFIG.APP_NAME}`,
      csv: buildCsvContent(headers, rows),
      rowCount: rows.length,
    };
  }

  if (reportType === 'suppliers') {
    const headers = ['التاريخ', 'المورد', 'المبلغ الإجمالي (دج)', 'المدفوع (دج)', 'المتبقي للمورد (دج)', 'العامل', 'ملاحظات'];
    const rows = invoices.map((inv) => {
      const total = typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0;
      const paid = typeof inv.paidAmount === 'number' ? inv.paidAmount : inv.paid ? total : 0;
      const remaining = typeof inv.remainingDebt === 'number' ? inv.remainingDebt : Math.max(0, total - paid);
      return [
        formatDateCell(inv.createdAt),
        inv.supplierName || '',
        total,
        paid,
        remaining,
        inv.createdByName || '',
        inv.note || '',
      ];
    });
    return {
      filename: `suppliers-${today}.csv`,
      title: `فواتير الموردين - ${APP_CONFIG.APP_NAME}`,
      csv: buildCsvContent(headers, rows),
      rowCount: rows.length,
    };
  }

  if (reportType === 'expenses') {
    const headers = ['التاريخ', 'الفئة', 'المبلغ (دج)', 'العامل', 'ملاحظات'];
    const rows = expenses.map((exp) => [
      formatDateCell(exp.createdAt),
      exp.category || exp.title || 'متفرقات',
      Number(exp.amount) || 0,
      exp.staffName || exp.createdByName || '',
      exp.note || '',
    ]);
    return {
      filename: `expenses-${today}.csv`,
      title: `المصاريف اليومية - ${APP_CONFIG.APP_NAME}`,
      csv: buildCsvContent(headers, rows),
      rowCount: rows.length,
    };
  }

  if (reportType === 'shifts') {
    const headers = ['التاريخ', 'العامل', 'النقد في الدرج (دج)', 'تسديدات الكريدي (دج)', 'المدفوع للموردين (دج)', 'المصاريف (دج)', 'صافي المناوبة (دج)', 'ملاحظات'];
    const rows = shiftClosings.map((sh) => [
      formatDateCell(sh.createdAt),
      sh.createdByName || '',
      typeof sh.cashInDrawer === 'number' ? sh.cashInDrawer : Number(sh.cashCounted) || 0,
      Number(sh.todaysCreditPayments) || 0,
      Number(sh.todaysSupplierPaid) || 0,
      Number(sh.todaysExpenses) || 0,
      Number(sh.netShiftBalance) || 0,
      sh.note || '',
    ]);
    return {
      filename: `shift-closings-${today}.csv`,
      title: `إغلاق الكيسة - ${APP_CONFIG.APP_NAME}`,
      csv: buildCsvContent(headers, rows),
      rowCount: rows.length,
    };
  }

  // Default: comprehensive report combining all operations
  const headers = ['التاريخ', 'القسم', 'البيان', 'المبلغ (دج)', 'العامل', 'ملاحظات'];
  const rows = [
    ...transactions.map((tx) => [
      formatDateCell(tx.createdAt),
      tx.type === CREDIT_TX_TYPES.PAYMENT || tx.type === 'payment' ? 'تسديد كريدي' : 'كريدي جديد',
      tx.customerName || '',
      Number(tx.amount) || 0,
      tx.staffName || tx.createdByName || '',
      tx.note || '',
    ]),
    ...invoices.map((inv) => [
      formatDateCell(inv.createdAt),
      'فاتورة مورد',
      inv.supplierName || '',
      typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0,
      inv.createdByName || '',
      inv.note || '',
    ]),
    ...expenses.map((exp) => [
      formatDateCell(exp.createdAt),
      'مصروف يومي',
      exp.category || exp.title || '',
      Number(exp.amount) || 0,
      exp.staffName || exp.createdByName || '',
      exp.note || '',
    ]),
    ...shiftClosings.map((sh) => [
      formatDateCell(sh.createdAt),
      'إغلاق الكيسة',
      'إغلاق مناوبة',
      typeof sh.cashInDrawer === 'number' ? sh.cashInDrawer : Number(sh.cashCounted) || 0,
      sh.createdByName || '',
      sh.note || '',
    ]),
  ];

  return {
    filename: `comprehensive-report-${today}.csv`,
    title: `تقرير شامل - ${APP_CONFIG.APP_NAME}`,
    csv: buildCsvContent(headers, rows),
    rowCount: rows.length,
  };
}

/**
 * Exports CSV via native Android Filesystem (Directory.Cache) + Share sheet
 * (for one-tap Save to Drive / WhatsApp / Telegram), with browser Blob download fallback on web.
 */
export async function exportReportToCsv(params) {
  const { filename, title, csv, rowCount } = generateReportCsv(params);

  if (isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: csv,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });

    await Share.share({
      title,
      text: `${title} (${rowCount} سجل)`,
      url: written.uri,
      dialogTitle: 'حفظ في Google Drive أو مشاركة',
    });

    return { platform: 'native', filename, rowCount };
  }

  // Web browser fallback
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { platform: 'web', filename, rowCount };
}
