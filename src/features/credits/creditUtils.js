import { APP_CONFIG, CREDIT_TX_TYPES, formatAmount } from '../../config/appConfig';
import { formatOperationDateTime, toDateSafe } from '../../utils/dateTime';

const ALGERIAN_MOBILE_REGEX = /^0[567]\d{8}$/;

/**
 * Strips spaces, dashes, and dots from a phone input.
 */
export function normalizeAlgerianPhone(raw) {
  return String(raw || '').replace(/[\s\-().]/g, '');
}

/**
 * Validates an Algerian 10-digit mobile number starting with 05, 06, or 07.
 */
export function isValidAlgerianPhone(raw) {
  const normalized = normalizeAlgerianPhone(raw);
  return ALGERIAN_MOBILE_REGEX.test(normalized);
}

/**
 * Converts a local Algerian number (05/06/07XXXXXXXX) to international 213XXXXXXXXX format.
 */
export function toWhatsApp213(raw) {
  const normalized = normalizeAlgerianPhone(raw);
  if (normalized.startsWith('213') && normalized.length === 12) {
    return normalized;
  }
  if (normalized.startsWith('0') && normalized.length === 10) {
    return `213${normalized.slice(1)}`;
  }
  return normalized;
}

/**
 * Builds a polite Arabic WhatsApp reminder/statement URL for a customer's credit balance.
 * When `transactions` are supplied, appends the latest 5 entries formatted with `DD/MM/YYYY • HH:mm`.
 */
export function buildWhatsAppReminderUrl({
  phone,
  fullName,
  currentBalance,
  nextDueDate,
  storeName = APP_CONFIG.APP_NAME,
  transactions = [],
}) {
  const internationalPhone = toWhatsApp213(phone);
  const formattedDebt = `${formatAmount(currentBalance)} ${APP_CONFIG.CURRENCY}`;
  const dueLine = nextDueDate
    ? `\nتاريخ الاستحقاق المحدد: ${nextDueDate}`
    : '';

  const recentTxs = Array.isArray(transactions) ? transactions.slice(0, 5) : [];
  const statementBlock =
    recentTxs.length > 0
      ? `\nآخر العمليات:\n` +
        recentTxs
          .map((tx, idx) => {
            const isPayment = tx.type === CREDIT_TX_TYPES.PAYMENT || tx.type === 'payment';
            const typeLabel = isPayment ? 'تسديد' : 'دين';
            const dtStr = formatOperationDateTime(tx.createdAt) || '—';
            return `${idx + 1}. ${dtStr} | ${typeLabel}: ${formatAmount(tx.amount)} ${APP_CONFIG.CURRENCY}`;
          })
          .join('\n')
      : '';

  const message =
    `السلام عليكم ${fullName || 'زبوننا الكريم'}،\n` +
    `تذكير لطيف من ${storeName} بخصوص رصيد الكريدي الحالي لديكم: ${formattedDebt}.${dueLine}${statementBlock}\n` +
    `نشكركم على ثقتكم وتعاملكم معنا.`;

  return `https://wa.me/${internationalPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Rounds currency to 2 decimal places safely to avoid floating-point drift.
 */
export function roundCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Computes the next customer balance atomically for DEBT or PAYMENT.
 */
export function computeNextBalance(currentBalance, type, amount) {
  const current = roundCurrency(currentBalance);
  const delta = roundCurrency(amount);
  if (type === CREDIT_TX_TYPES.PAYMENT || type === 'payment') {
    return roundCurrency(current - delta);
  }
  return roundCurrency(current + delta);
}

/**
 * Returns the signed balance delta of a credit transaction (+ for DEBT, - for PAYMENT).
 */
export function computeSignedTxAmount(type, amount) {
  const delta = roundCurrency(amount);
  if (type === CREDIT_TX_TYPES.PAYMENT || type === 'payment') {
    return -delta;
  }
  return delta;
}

/**
 * Recomputes a customer's balance atomically when an existing transaction is edited.
 */
export function recomputeBalanceAfterTxEdit(
  currentBalance,
  oldType,
  oldAmount,
  newType,
  newAmount
) {
  const current = roundCurrency(currentBalance);
  const oldDelta = computeSignedTxAmount(oldType, oldAmount);
  const newDelta = computeSignedTxAmount(newType, newAmount);
  return roundCurrency(current - oldDelta + newDelta);
}

/**
 * Recomputes a customer's balance atomically when an existing transaction is deleted.
 */
export function recomputeBalanceAfterTxDelete(currentBalance, oldType, oldAmount) {
  const current = roundCurrency(currentBalance);
  const oldDelta = computeSignedTxAmount(oldType, oldAmount);
  return roundCurrency(current - oldDelta);
}

/**
 * Returns credit limit severity status and percentage.
 * - >= 100% => 'exceeded' (Red)
 * - >= 80%  => 'warning' (Amber)
 * - < 80%   => 'safe'
 */
export function getCreditLimitStatus(currentBalance, creditLimit) {
  const balance = roundCurrency(currentBalance);
  const limit = roundCurrency(creditLimit);
  if (limit <= 0) {
    return { level: balance > 0 ? 'exceeded' : 'safe', percent: balance > 0 ? 100 : 0 };
  }
  const percent = Math.round((balance / limit) * 100);
  if (balance >= limit) {
    return { level: 'exceeded', percent };
  }
  if (balance >= limit * 0.8) {
    return { level: 'warning', percent };
  }
  return { level: 'safe', percent };
}

/**
 * Formats a Date into local YYYY-MM-DD.
 */
export function getLocalIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Checks whether a customer with positive balance has a due date today or in the past.
 */
export function isDueTodayOrOverdue(nextDueDate, currentBalance, referenceDate = new Date()) {
  if (!nextDueDate || roundCurrency(currentBalance) <= 0) return false;
  const todayIso = getLocalIsoDate(referenceDate);
  return String(nextDueDate).slice(0, 10) <= todayIso;
}

export { toDateSafe };

/**
 * Sums total positive customer balances across all customers.
 */
export function sumTotalCredits(customers = []) {
  return roundCurrency(
    customers.reduce((acc, c) => acc + Math.max(0, roundCurrency(c.currentBalance)), 0)
  );
}

/**
 * Sums all PAYMENT transactions recorded today (local date).
 */
export function sumTodaysPayments(transactions = [], referenceDate = new Date()) {
  const todayIso = getLocalIsoDate(referenceDate);
  return roundCurrency(
    transactions.reduce((acc, tx) => {
      const isPayment = tx.type === CREDIT_TX_TYPES.PAYMENT || tx.type === 'payment';
      if (!isPayment) return acc;
      const dt = toDateSafe(tx.createdAt);
      if (!dt || getLocalIsoDate(dt) !== todayIso) return acc;
      return acc + Math.max(0, roundCurrency(tx.amount));
    }, 0)
  );
}
