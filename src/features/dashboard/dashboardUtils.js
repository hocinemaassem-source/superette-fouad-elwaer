import { COLLECTIONS, CREDIT_TX_TYPES } from '../../config/appConfig';
import { getLocalIsoDate, toDateSafe } from '../credits/creditUtils';
import { LOW_STOCK_URGENCIES } from '../operations/operationsUtils';

/**
 * Counts unresolved urgent low-stock items.
 */
export function countUrgentLowStock(items = []) {
  return items.filter(
    (item) => item.resolved !== true && (item.urgency === LOW_STOCK_URGENCIES.URGENT || !item.urgency)
  ).length;
}

/**
 * Merges credits, payments, supplier invoices, expenses, and shift closings
 * into a unified reverse-chronological activity feed.
 */
export function buildActivityFeed({
  transactions = [],
  invoices = [],
  expenses = [],
  shiftClosings = [],
}) {
  const entries = [];

  for (const tx of transactions) {
    const isPayment = tx.type === CREDIT_TX_TYPES.PAYMENT || tx.type === 'payment';
    const dt = toDateSafe(tx.createdAt);
    entries.push({
      id: `tx-${tx.id}`,
      docId: tx.id,
      collection: COLLECTIONS.CREDIT_TRANSACTIONS,
      customerId: tx.customerId || '',
      kind: isPayment ? 'payment' : 'credit',
      kindLabel: isPayment ? 'تسديد كريدي' : 'كريدي جديد',
      title: tx.customerName || 'زبون',
      amount: Number(tx.amount) || 0,
      staffName: tx.staffName || tx.createdByName || 'المستخدم',
      note: tx.note || '',
      date: dt,
      timestamp: dt ? dt.getTime() : 0,
      raw: tx,
    });
  }

  for (const inv of invoices) {
    const dt = toDateSafe(inv.createdAt);
    const total = typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0;
    entries.push({
      id: `inv-${inv.id}`,
      docId: inv.id,
      collection: COLLECTIONS.SUPPLIER_INVOICES,
      kind: 'supplier',
      kindLabel: 'فاتورة مورد',
      title: inv.supplierName || 'مورد',
      amount: total,
      staffName: inv.createdByName || 'المستخدم',
      note: inv.note || '',
      date: dt,
      timestamp: dt ? dt.getTime() : 0,
      raw: inv,
    });
  }

  for (const exp of expenses) {
    const dt = toDateSafe(exp.createdAt);
    entries.push({
      id: `exp-${exp.id}`,
      docId: exp.id,
      collection: COLLECTIONS.EXPENSES,
      kind: 'expense',
      kindLabel: 'مصروف يومي',
      title: exp.category || exp.title || 'مصروف',
      amount: Number(exp.amount) || 0,
      staffName: exp.staffName || exp.createdByName || 'المستخدم',
      note: exp.note || '',
      date: dt,
      timestamp: dt ? dt.getTime() : 0,
      raw: exp,
    });
  }

  for (const sh of shiftClosings) {
    const dt = toDateSafe(sh.createdAt);
    const cash = typeof sh.cashInDrawer === 'number' ? sh.cashInDrawer : Number(sh.cashCounted) || 0;
    entries.push({
      id: `sh-${sh.id}`,
      docId: sh.id,
      collection: COLLECTIONS.SHIFT_CLOSINGS,
      kind: 'shift',
      kindLabel: 'إغلاق الكيسة',
      title: 'إغلاق مناوبة',
      amount: cash,
      staffName: sh.createdByName || 'المستخدم',
      note: sh.note || '',
      date: dt,
      timestamp: dt ? dt.getTime() : 0,
      raw: sh,
    });
  }

  return entries.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Filters chronological activity feed by time range ('today' | 'week' | 'month') and optional staff name.
 */
export function filterActivityFeed(
  entries = [],
  { range = 'today', staffName = 'ALL', referenceDate = new Date() } = {}
) {
  const todayIso = getLocalIsoDate(referenceDate);
  const weekStart = new Date(referenceDate);
  weekStart.setDate(referenceDate.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);

  const monthYear = referenceDate.getFullYear();
  const monthIndex = referenceDate.getMonth();

  return entries.filter((entry) => {
    if (staffName && staffName !== 'ALL' && entry.staffName !== staffName) {
      return false;
    }

    if (!entry.date) return range === 'month';

    if (range === 'today') {
      return getLocalIsoDate(entry.date) === todayIso;
    }
    if (range === 'week') {
      return entry.date >= weekStart;
    }
    if (range === 'month') {
      return entry.date.getFullYear() === monthYear && entry.date.getMonth() === monthIndex;
    }
    return true;
  });
}
