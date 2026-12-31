import { getLocalIsoDate, roundCurrency, toDateSafe } from '../credits/creditUtils';

export const EXPENSE_CATEGORIES = ['خبز', 'حليب', 'نقل', 'كهرباء', 'متفرقات'];

export const LOW_STOCK_URGENCIES = {
  URGENT: 'عاجل',
  NORMAL: 'عادي',
};

/**
 * Auto-calculates remaining supplier debt (totalAmount - paidAmount), clamped at >= 0.
 */
export function computeRemainingDebt(totalAmount, paidAmount) {
  const total = Math.max(0, roundCurrency(totalAmount));
  const paid = Math.max(0, roundCurrency(paidAmount));
  return Math.max(0, roundCurrency(total - paid));
}

/**
 * Sums total incoming goods (totalAmount or legacy amount) recorded today.
 */
export function sumTodaysIncomingGoods(invoices = [], referenceDate = new Date()) {
  const todayIso = getLocalIsoDate(referenceDate);
  return roundCurrency(
    invoices.reduce((sum, inv) => {
      const dt = toDateSafe(inv.createdAt);
      if (!dt || getLocalIsoDate(dt) !== todayIso) return sum;
      const val =
        typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0;
      return sum + Math.max(0, roundCurrency(val));
    }, 0)
  );
}

/**
 * Sums total cash paid to suppliers today.
 */
export function sumTodaysSupplierPaid(invoices = [], referenceDate = new Date()) {
  const todayIso = getLocalIsoDate(referenceDate);
  return roundCurrency(
    invoices.reduce((sum, inv) => {
      const dt = toDateSafe(inv.createdAt);
      if (!dt || getLocalIsoDate(dt) !== todayIso) return sum;
      const val =
        typeof inv.paidAmount === 'number'
          ? inv.paidAmount
          : inv.paid
            ? Number(inv.amount) || 0
            : 0;
      return sum + Math.max(0, roundCurrency(val));
    }, 0)
  );
}

/**
 * Sums all remaining unpaid supplier debt across invoices.
 */
export function sumRemainingSupplierDebt(invoices = []) {
  return roundCurrency(
    invoices.reduce((sum, inv) => {
      if (typeof inv.remainingDebt === 'number') {
        return sum + Math.max(0, roundCurrency(inv.remainingDebt));
      }
      if (inv.paid === false && typeof inv.amount === 'number') {
        return sum + Math.max(0, roundCurrency(inv.amount));
      }
      return sum;
    }, 0)
  );
}

/**
 * Sums daily expenses recorded today.
 */
export function sumTodaysExpenses(expenses = [], referenceDate = new Date()) {
  const todayIso = getLocalIsoDate(referenceDate);
  return roundCurrency(
    expenses.reduce((sum, exp) => {
      const dt = toDateSafe(exp.createdAt);
      if (!dt || getLocalIsoDate(dt) !== todayIso) return sum;
      return sum + Math.max(0, roundCurrency(exp.amount));
    }, 0)
  );
}

/**
 * Computes net shift summary for End-of-Shift Cash Closing.
 * Net = cashInDrawer + todaysCreditPayments - todaysSupplierPaid - todaysExpenses
 */
export function computeShiftNetSummary({
  cashInDrawer = 0,
  todaysCreditPayments = 0,
  todaysSupplierPaid = 0,
  todaysExpenses = 0,
}) {
  const cash = Math.max(0, roundCurrency(cashInDrawer));
  const payments = Math.max(0, roundCurrency(todaysCreditPayments));
  const supplierPaid = Math.max(0, roundCurrency(todaysSupplierPaid));
  const expenses = Math.max(0, roundCurrency(todaysExpenses));
  const totalOutflows = roundCurrency(supplierPaid + expenses);
  const netShiftBalance = roundCurrency(cash + payments - totalOutflows);

  return {
    cashInDrawer: cash,
    todaysCreditPayments: payments,
    todaysSupplierPaid: supplierPaid,
    todaysExpenses: expenses,
    totalOutflows,
    netShiftBalance,
  };
}
