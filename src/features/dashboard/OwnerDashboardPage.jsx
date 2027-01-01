import { useMemo, useState } from 'react';
import {
  Wallet,
  Truck,
  Receipt,
  AlertCircle,
  FileSpreadsheet,
  Activity,
  Download,
  Database,
} from 'lucide-react';
import { APP_CONFIG, COLLECTIONS, ROLES } from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { useToast } from '../../components/ui/ToastContext';
import { CardSkeleton, StatSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { OwnerRecordActions } from '../../components/ui/OwnerRecordActions';
import { MoneyAmount, OperationDateTime } from '../../components/ui/LtrValue';
import { deleteCreditTransaction } from '../credits/creditService';
import { sumTotalCredits } from '../credits/creditUtils';
import {
  deleteExpense,
  deleteShiftClosing,
  deleteSupplierInvoice,
} from '../operations/operationsService';
import { sumRemainingSupplierDebt, sumTodaysExpenses } from '../operations/operationsUtils';
import { exportReportToCsv } from '../../services/exportCsv';
import { exportJsonBackup } from '../../services/exportJsonBackup';
import { triggerLightHaptic } from '../../services/nativeBridge';
import {
  buildActivityFeed,
  countUrgentLowStock,
  filterActivityFeed,
} from './dashboardUtils';
import { ActivityEditModal } from './ActivityEditModal';
import { StaffAccessCard } from './StaffAccessCard';

const TIME_FILTERS = [
  { id: 'today', label: 'اليوم' },
  { id: 'week', label: 'هذا الأسبوع' },
  { id: 'month', label: 'هذا الشهر' },
];

const EXPORT_BUTTONS = [
  { id: 'comprehensive', label: 'تقرير شامل' },
  { id: 'credits', label: 'دفتر الكريدي' },
  { id: 'suppliers', label: 'فواتير الموردين' },
  { id: 'expenses', label: 'المصاريف' },
  { id: 'shifts', label: 'إغلاق الكيسة' },
];

const KIND_BADGE_STYLES = {
  payment: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  credit: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  supplier: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  expense: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
  shift: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
};

function getDeleteConfirmContent(entry, isOrphanedCredit) {
  if (!entry) return { title: 'تأكيد الحذف', message: '' };
  const amountLabel = `${entry.amount ?? 0} ${APP_CONFIG.CURRENCY}`;

  if (entry.collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
    return {
      title: 'تأكيد حذف العملية',
      message: isOrphanedCredit
        ? `هل أنت متأكد من حذف عملية ${entry.kindLabel} الخاصة بـ «${entry.title}» بقيمة ${amountLabel}؟ حساب الزبون غير موجود (محذوف مسبقاً)، وسيتم حذف العملية فقط وتحديث الإجماليات.`
        : `هل أنت متأكد من حذف عملية ${entry.kindLabel} الخاصة بـ «${entry.title}» بقيمة ${amountLabel}؟ سيتم إعادة حساب رصيد الزبون تلقائياً.`,
    };
  }
  if (entry.collection === COLLECTIONS.SUPPLIER_INVOICES) {
    return {
      title: 'تأكيد حذف فاتورة المورد',
      message: `هل أنت متأكد من حذف فاتورة المورد «${entry.title}» بقيمة ${amountLabel}؟ سيتم إعادة حساب ديون الموردين تلقائياً وحذف صورة البون إن وجدت.`,
    };
  }
  if (entry.collection === COLLECTIONS.EXPENSES) {
    return {
      title: 'تأكيد حذف المصروف',
      message: `هل أنت متأكد من حذف مصروف «${entry.title}» بقيمة ${amountLabel}؟ سيتم تحديث إجماليات اليوم والصندوق فوراً.`,
    };
  }
  return {
    title: 'تأكيد حذف إغلاق المناوبة',
    message: `هل أنت متأكد من حذف سجل إغلاق المناوبة (${entry.staffName || 'إغلاق مناوبة'})؟ لا يمكن التراجع عن هذا الإجراء.`,
  };
}

export function OwnerDashboardPage({ onNavigate, profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting: isDeletingEntry, runWithLock: runDeleteLock } = useSubmitLock();

  const customersQuery = useFirestoreCollection(COLLECTIONS.CUSTOMERS, { maxItems: 200 });
  const txQuery = useFirestoreCollection(COLLECTIONS.CREDIT_TRANSACTIONS, { maxItems: 200 });
  const invoicesQuery = useFirestoreCollection(COLLECTIONS.SUPPLIER_INVOICES, { maxItems: 150 });
  const expensesQuery = useFirestoreCollection(COLLECTIONS.EXPENSES, { maxItems: 150 });
  const lowStockQuery = useFirestoreCollection(COLLECTIONS.LOW_STOCK, { maxItems: 100 });
  const shiftsQuery = useFirestoreCollection(COLLECTIONS.SHIFT_CLOSINGS, { maxItems: 60 });

  const [timeRange, setTimeRange] = useState('today');
  const [staffFilter, setStaffFilter] = useState('ALL');
  const [exportingId, setExportingId] = useState('');
  const [exportingJson, setExportingJson] = useState(false);

  // Owner-only edit & delete state for activity feed cards
  const [editingEntry, setEditingEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(null);

  const isLoading =
    customersQuery.loading &&
    txQuery.loading &&
    invoicesQuery.loading &&
    expensesQuery.loading;

  const firstError =
    customersQuery.error ||
    txQuery.error ||
    invoicesQuery.error ||
    expensesQuery.error ||
    lowStockQuery.error ||
    shiftsQuery.error;

  const handleRetryAll = () => {
    customersQuery.retry();
    txQuery.retry();
    invoicesQuery.retry();
    expensesQuery.retry();
    lowStockQuery.retry();
    shiftsQuery.retry();
  };

  const totalCredits = useMemo(
    () => sumTotalCredits(customersQuery.items),
    [customersQuery.items]
  );
  const totalSupplierDebt = useMemo(
    () => sumRemainingSupplierDebt(invoicesQuery.items),
    [invoicesQuery.items]
  );
  const todaysExpenses = useMemo(
    () => sumTodaysExpenses(expensesQuery.items),
    [expensesQuery.items]
  );
  const urgentLowStockCount = useMemo(
    () => countUrgentLowStock(lowStockQuery.items),
    [lowStockQuery.items]
  );

  const allActivities = useMemo(
    () =>
      buildActivityFeed({
        transactions: txQuery.items,
        invoices: invoicesQuery.items,
        expenses: expensesQuery.items,
        shiftClosings: shiftsQuery.items,
      }),
    [txQuery.items, invoicesQuery.items, expensesQuery.items, shiftsQuery.items]
  );

  const staffNames = useMemo(() => {
    const names = new Set();
    allActivities.forEach((entry) => {
      if (entry.staffName) names.add(entry.staffName);
    });
    return Array.from(names);
  }, [allActivities]);

  const filteredActivities = useMemo(
    () =>
      filterActivityFeed(allActivities, {
        range: timeRange,
        staffName: staffFilter,
      }),
    [allActivities, timeRange, staffFilter]
  );

  const handleExport = async (reportType, label) => {
    setExportingId(reportType);
    try {
      const res = await exportReportToCsv({
        reportType,
        customers: customersQuery.items,
        transactions: txQuery.items,
        invoices: invoicesQuery.items,
        expenses: expensesQuery.items,
        shiftClosings: shiftsQuery.items,
      });
      showToast({
        message: `تم تصدير «${label}» (${res.rowCount} سجل) بنجاح.`,
        type: 'success',
      });
    } catch {
      showToast({ message: `تعذّر تصدير «${label}».`, type: 'error' });
    } finally {
      setExportingId('');
    }
  };

  const handleExportJsonBackup = async () => {
    if (!isOwner || exportingJson) return;
    setExportingJson(true);
    try {
      const res = await exportJsonBackup({
        storeName,
        customers: customersQuery.items,
        transactions: txQuery.items,
        invoices: invoicesQuery.items,
        expenses: expensesQuery.items,
        shiftClosings: shiftsQuery.items,
      });
      await triggerLightHaptic();
      showToast({
        message: `تم تصدير النسخة الاحتياطية (${res.totalRecords} سجل) بنجاح.`,
        type: 'success',
      });
    } catch {
      showToast({ message: 'تعذّر تصدير النسخة الاحتياطية (JSON).', type: 'error' });
    } finally {
      setExportingJson(false);
    }
  };

  const customerIdsSet = useMemo(
    () => new Set(customersQuery.items.map((c) => c.id)),
    [customersQuery.items]
  );

  const isEntryOrphanedCredit = (entry) =>
    Boolean(
      entry &&
        entry.collection === COLLECTIONS.CREDIT_TRANSACTIONS &&
        !customersQuery.loading &&
        (!entry.customerId || !customerIdsSet.has(entry.customerId))
    );

  const handleConfirmDeleteEntry = async () => {
    if (!deletingEntry?.docId || !isOwner) return;
    const target = deletingEntry;
    const orphaned = isEntryOrphanedCredit(target);

    await runDeleteLock(async () => {
      try {
        if (target.collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
          await deleteCreditTransaction({ transactionId: target.docId, profile });
          await triggerLightHaptic();
          showToast({
            message: orphaned
              ? 'تم حذف العملية وتحديث الإجماليات بنجاح.'
              : 'تم حذف العملية وإعادة حساب رصيد الزبون تلقائياً.',
            type: 'success',
          });
        } else if (target.collection === COLLECTIONS.SUPPLIER_INVOICES) {
          await deleteSupplierInvoice({ invoiceId: target.docId, profile });
          await triggerLightHaptic();
          showToast({
            message: 'تم حذف فاتورة المورد وتحديث إجمالي ديون الموردين.',
            type: 'success',
          });
        } else if (target.collection === COLLECTIONS.EXPENSES) {
          await deleteExpense({ expenseId: target.docId, profile });
          await triggerLightHaptic();
          showToast({ message: 'تم حذف المصروف وتحديث الإجماليات.', type: 'success' });
        } else if (target.collection === COLLECTIONS.SHIFT_CLOSINGS) {
          await deleteShiftClosing({ shiftId: target.docId, profile });
          await triggerLightHaptic();
          showToast({ message: 'تم حذف سجل إغلاق المناوبة بنجاح.', type: 'success' });
        }
        setDeletingEntry(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف العملية.', type: 'error' });
      }
    });
  };

  const deleteConfirmContent = getDeleteConfirmContent(
    deletingEntry,
    isEntryOrphanedCredit(deletingEntry)
  );

  return (
    <div className="space-y-5">
      {/* Top 2x2 KPI Cards */}
      <section aria-label="المؤشرات الرئيسية">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 mb-3">
          لوحة متابعة المالك المباشرة
        </h2>

        {isLoading ? (
          <StatSkeleton count={4} />
        ) : firstError ? (
          <ErrorBanner message={firstError} onRetry={handleRetryAll} />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('credits')}
              className="min-h-[96px] rounded-2xl bg-emerald-600 text-white p-4 text-start flex flex-col justify-between shadow-sm active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-emerald-100">
                <span className="text-[11px] font-bold">إجمالي الكريدي عند الزبائن</span>
                <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              </div>
              <MoneyAmount amount={totalCredits} className="text-lg text-white" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="min-h-[96px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  ديون الموردين
                </span>
                <Truck className="w-5 h-5 shrink-0" aria-hidden="true" />
              </div>
              <MoneyAmount
                amount={totalSupplierDebt}
                className="text-lg text-slate-900 dark:text-slate-50"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('cash')}
              className="min-h-[96px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  مصاريف اليوم
                </span>
                <Receipt className="w-5 h-5 shrink-0" aria-hidden="true" />
              </div>
              <MoneyAmount
                amount={todaysExpenses}
                className="text-lg text-slate-900 dark:text-slate-50"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('more', 'low_stock')}
              className="min-h-[96px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  نواقص عاجلة
                </span>
                <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              </div>
              <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {urgentLowStockCount}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Owner-Only Staff Login Approval & Session Control Panel */}
      <StaffAccessCard isOwner={isOwner} />

      {/* One-Tap Excel / Google Drive CSV Export */}
      <section
        aria-label="تصدير الجداول"
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
      >
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
              تصدير الجداول (Excel / Drive)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              ملفات CSV بترميز عربي جاهز للحفظ في Google Drive أو Excel بنقرة واحدة.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {EXPORT_BUTTONS.map((btn) => (
            <button
              key={btn.id}
              type="button"
              disabled={exportingId === btn.id}
              onClick={() => handleExport(btn.id, btn.label)}
              className={`min-h-[48px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                btn.id === 'comprehensive'
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{exportingId === btn.id ? 'جاري التصدير...' : btn.label}</span>
            </button>
          ))}
        </div>

        {isOwner && (
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              disabled={exportingJson || isLoading}
              onClick={handleExportJsonBackup}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-950/70 hover:bg-slate-800 dark:hover:bg-emerald-900/70 disabled:opacity-60 text-white dark:text-emerald-200 border border-slate-800 dark:border-emerald-800/70 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition"
            >
              <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{exportingJson ? 'جاري تجهيز النسخة...' : 'تصدير نسخة احتياطية (JSON)'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Live Chronological Activity Feed */}
      <section aria-label="التقرير الفوري المرتب" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            <span>التقرير الفوري المرتب</span>
          </h3>
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
            {filteredActivities.length}
          </span>
        </div>

        {/* Time & Staff Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {TIME_FILTERS.map((tf) => {
            const active = timeRange === tf.id;
            return (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeRange(tf.id)}
                className={`min-h-[48px] px-3.5 rounded-xl text-xs font-bold border transition ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {tf.label}
              </button>
            );
          })}

          <select
            aria-label="تصفية حسب العامل"
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="min-h-[48px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
          >
            <option value="ALL">حسب العامل: الكل</option>
            {staffNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <CardSkeleton count={3} />
        ) : filteredActivities.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="لا توجد عمليات في هذه الفترة"
            description="ستظهر هنا كل عمليات الكريدي، الموردين، المصاريف، وإغلاق الكيسة فور تسجيلها."
          />
        ) : (
          <ul className="space-y-2.5">
            {filteredActivities.slice(0, 40).map((entry) => {
              const isOrphaned = isEntryOrphanedCredit(entry);
              return (
                <li
                  key={entry.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md shrink-0 ${
                            KIND_BADGE_STYLES[entry.kind] || KIND_BADGE_STYLES.supplier
                          }`}
                        >
                          {entry.kindLabel}
                        </span>
                        <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {entry.title}
                        </p>
                        {isOrphaned && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md shrink-0 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/70 dark:border-rose-900/70">
                            زبون محذوف
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          العامل: {entry.staffName}
                          {entry.note ? ` • ${entry.note}` : ''}
                        </p>
                        <OperationDateTime
                          value={entry.date}
                          className="text-[11px] text-slate-400 dark:text-slate-500"
                        />
                      </div>
                    </div>

                    <MoneyAmount
                      amount={entry.amount}
                      className={
                        entry.kind === 'payment'
                          ? 'text-sm text-emerald-600 dark:text-emerald-400 shrink-0'
                          : 'text-sm text-slate-900 dark:text-slate-100 shrink-0'
                      }
                    />
                  </div>

                  {isOwner && (
                    <OwnerRecordActions
                      isOwner={isOwner}
                      itemLabel={`${entry.kindLabel} ${entry.title}`}
                      onEdit={() => setEditingEntry(entry)}
                      onDelete={() => setDeletingEntry(entry)}
                      className="pt-2 border-t border-slate-100 dark:border-slate-800 justify-end"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isOwner && (
        <>
          <ActivityEditModal
            open={Boolean(editingEntry)}
            entry={editingEntry}
            isOwner={isOwner}
            isOrphanedCredit={isEntryOrphanedCredit(editingEntry)}
            profile={profile}
            onClose={() => setEditingEntry(null)}
          />

          <ConfirmModal
            open={Boolean(deletingEntry)}
            title={deleteConfirmContent.title}
            message={deleteConfirmContent.message}
            confirmLabel="حذف"
            cancelLabel="إلغاء"
            variant="danger"
            isSubmitting={isDeletingEntry}
            onConfirm={handleConfirmDeleteEntry}
            onCancel={() => setDeletingEntry(null)}
          />
        </>
      )}
    </div>
  );
}
