import { useState } from 'react';
import { X, AlertTriangle, ShieldAlert, Wallet, Banknote } from 'lucide-react';
import { APP_CONFIG, CREDIT_TX_TYPES, ROLES, formatAmount } from '../../config/appConfig';
import { MoneyAmount } from '../../components/ui/LtrValue';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { recordCreditTransaction } from './creditService';
import { computeNextBalance, roundCurrency } from './creditUtils';

export function TransactionModal({
  open,
  onClose,
  customer,
  initialType = CREDIT_TX_TYPES.DEBT,
  profile,
  strictLimit = false,
}) {
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const [type, setType] = useState(initialType);
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(customer?.nextDueDate || '');
  const [note, setNote] = useState('');
  const [confirmLimitOverride, setConfirmLimitOverride] = useState(false);
  const [error, setError] = useState('');

  if (!open || !customer) return null;

  const currentBalance = roundCurrency(customer.currentBalance || 0);
  const creditLimit = roundCurrency(customer.creditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT);
  const numericAmount = roundCurrency(amount);
  const projectedBalance =
    numericAmount > 0 ? computeNextBalance(currentBalance, type, numericAmount) : currentBalance;

  const isDebt = type === CREDIT_TX_TYPES.DEBT;
  const willExceedLimit = isDebt && numericAmount > 0 && projectedBalance > creditLimit;
  const isStaff = profile?.role === ROLES.STAFF;
  const blockedByStrictLimit = willExceedLimit && strictLimit && isStaff;

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setError('');

      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        setError('يرجى إدخال مبلغ صحيح أكبر من الصفر.');
        return;
      }

      if (blockedByStrictLimit) {
        setError('لا يمكن إتمام العملية: تم تفعيل «السقف الصارم» من طرف المالك.');
        return;
      }

      if (willExceedLimit && !confirmLimitOverride) {
        setConfirmLimitOverride(true);
        return;
      }

      try {
        await recordCreditTransaction({
          customerId: customer.id,
          type,
          amount: numericAmount,
          dueDate,
          note,
          profile,
        });

        await triggerLightHaptic();
        const isolatedAmount = `\u2066${formatAmount(numericAmount)}\u2069`;
        showToast({
          message: isDebt
            ? `تم تسجيل دين بقيمة ${isolatedAmount} ${APP_CONFIG.CURRENCY} بنجاح.`
            : `تم تسجيل تسديد بقيمة ${isolatedAmount} ${APP_CONFIG.CURRENCY} بنجاح.`,
          type: 'success',
        });
        onClose();
      } catch (err) {
        const msg = err.message || 'تعذّر تسجيل العملية.';
        setError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credit-tx-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="min-w-0">
            <h3
              id="credit-tx-modal-title"
              className="text-lg font-extrabold text-slate-900 dark:text-slate-50 truncate"
            >
              {customer.fullName || customer.customerName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              الرصيد الحالي: <MoneyAmount amount={currentBalance} /> • السقف:{' '}
              <MoneyAmount amount={creditLimit} />
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Type Switcher */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <button
            type="button"
            onClick={() => {
              setType(CREDIT_TX_TYPES.DEBT);
              setConfirmLimitOverride(false);
            }}
            className={`min-h-[48px] rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 border transition ${
              isDebt
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            <Wallet className="w-4 h-4" aria-hidden="true" />
            <span>أخذ سلعة (كريدي)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setType(CREDIT_TX_TYPES.PAYMENT);
              setConfirmLimitOverride(false);
            }}
            className={`min-h-[48px] rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 border transition ${
              !isDebt
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            <Banknote className="w-4 h-4" aria-hidden="true" />
            <span>تسديد دفعة</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {blockedByStrictLimit && (
          <div
            role="alert"
            className="mb-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 p-3.5 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200"
          >
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold">تم حظر التجاوز (السقف الصارم مفعّل)</p>
              <p className="mt-0.5">
                المالك فعّل وضع السقف الصارم. لا يمكن تسجيل دين يتجاوز{' '}
                <MoneyAmount amount={creditLimit} /> لهذا الزبون.
              </p>
            </div>
          </div>
        )}

        {willExceedLimit && !blockedByStrictLimit && (
          <div
            role="alert"
            className="mb-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-3.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200"
          >
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold">تحذير: تجاوز سقف الكريدي!</p>
              <p className="mt-0.5">
                سيرتفع رصيد الزبون إلى <MoneyAmount amount={projectedBalance} /> وهو أعلى من السقف
                المحدد (<MoneyAmount amount={creditLimit} />).
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          <div>
            <label
              htmlFor="tx-amount-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              المبلغ ({APP_CONFIG.CURRENCY}) *
            </label>
            <input
              id="tx-amount-input"
              type="number"
              inputMode="decimal"
              dir="ltr"
              min="1"
              step="any"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setConfirmLimitOverride(false);
              }}
              placeholder="0"
              className="w-full min-h-[52px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left text-lg font-extrabold focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="rounded-xl bg-slate-100 dark:bg-slate-800/70 px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-600 dark:text-slate-300">الرصيد بعد العملية:</span>
            <MoneyAmount
              amount={projectedBalance}
              className={
                projectedBalance > creditLimit
                  ? 'text-sm text-rose-600 dark:text-rose-400'
                  : 'text-sm text-emerald-700 dark:text-emerald-400'
              }
            />
          </div>

          <div>
            <label
              htmlFor="tx-due-date-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              تحديث موعد التسديد (اختياري)
            </label>
            <input
              id="tx-due-date-input"
              type="date"
              dir="ltr"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="tx-note-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              ملاحظة (اختياري)
            </label>
            <input
              id="tx-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: مواد غذائية / تسديد نقدي"
              maxLength={300}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting || blockedByStrictLimit}
            className={`w-full min-h-[52px] rounded-2xl text-white font-extrabold text-base transition disabled:opacity-50 ${
              confirmLimitOverride
                ? 'bg-rose-600 hover:bg-rose-700'
                : isDebt
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {isSubmitting
              ? 'جاري الحفظ...'
              : confirmLimitOverride
                ? 'تأكيد تسجيل الدين رغم تجاوز السقف'
                : isDebt
                  ? 'تأكيد تسجيل الدين'
                  : 'تأكيد تسجيل التسديد'}
          </button>
        </form>
      </div>
    </div>
  );
}
