import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { APP_CONFIG } from '../config/appConfig';
import { toDateSafe } from '../utils/dateTime';

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

/**
 * Recursively converts Firestore Timestamp / Date objects into clean ISO strings
 * so the exported JSON backup is portable and human-readable.
 */
export function serializeFirestoreValue(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function' || typeof value.seconds === 'number') {
      const dt = toDateSafe(value);
      return dt ? dt.toISOString() : null;
    }
    if (Array.isArray(value)) {
      return value.map(serializeFirestoreValue);
    }
    const serialized = {};
    for (const [key, val] of Object.entries(value)) {
      serialized[key] = serializeFirestoreValue(val);
    }
    return serialized;
  }
  return value;
}

/**
 * Builds a timestamped filename (`superette-backup-YYYY-MM-DD_HH-mm.json`)
 * and structured JSON backup payload covering customers, debts, suppliers, expenses, and shifts.
 */
export function buildJsonBackupPayload({
  storeName = APP_CONFIG.APP_NAME,
  customers = [],
  transactions = [],
  invoices = [],
  expenses = [],
  shiftClosings = [],
  referenceDate = new Date(),
} = {}) {
  const pad = (n) => String(n).padStart(2, '0');
  const d = referenceDate;
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
  const filename = `superette-backup-${stamp}.json`;

  const data = {
    customers: serializeFirestoreValue(customers),
    debts: serializeFirestoreValue(transactions),
    suppliers: serializeFirestoreValue(invoices),
    expenses: serializeFirestoreValue(expenses),
    shifts: serializeFirestoreValue(shiftClosings),
  };

  const totalRecords =
    data.customers.length +
    data.debts.length +
    data.suppliers.length +
    data.expenses.length +
    data.shifts.length;

  const payload = {
    appName: storeName || APP_CONFIG.APP_NAME,
    version: '1.0',
    exportedAt: d.toISOString(),
    counts: {
      customers: data.customers.length,
      debts: data.debts.length,
      suppliers: data.suppliers.length,
      expenses: data.expenses.length,
      shifts: data.shifts.length,
      total: totalRecords,
    },
    data,
  };

  return {
    filename,
    title: `نسخة احتياطية - ${storeName || APP_CONFIG.APP_NAME}`,
    json: JSON.stringify(payload, null, 2),
    payload,
    totalRecords,
  };
}

/**
 * Exports a manual JSON backup:
 * - On Android (Capacitor): writes UTF-8 JSON to Directory.Cache via `@capacitor/filesystem`
 *   and opens the native share sheet via `@capacitor/share`.
 * - On Web: triggers a clean Blob `.json` download.
 */
export async function exportJsonBackup(params) {
  const { filename, title, json, totalRecords } = buildJsonBackupPayload(params);

  if (isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });

    await Share.share({
      title,
      text: `${title} (${totalRecords} سجل)`,
      url: written.uri,
      dialogTitle: 'حفظ النسخة الاحتياطية (JSON)',
    });

    return { platform: 'native', filename, totalRecords };
  }

  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return { platform: 'web', filename, totalRecords };
}
