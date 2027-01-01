import { useEffect, useState } from 'react';
import { X, Save } from 'lucide-react';
import { APP_CONFIG, COLLECTIONS, CREDIT_TX_TYPES } from '../../config/appConfig';
import { MoneyAmount } from '../../components/ui/LtrValue';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { updateCreditTransaction } from '../credits/creditService';
import {
  updateExpense,
  updateShiftClosing,
  updateSupplierInvoice,
} from '../operations/operationsService';
import { EXPENSE_CATEGORIES, computeRemainingDebt } from '../operations/operationsUtils';

function normalizeTxType(rawType) {
  return rawType === CREDIT_TX_TYPES.PAYMENT || rawType === 'payment'
    ? CREDIT_TX_TYPES.PAYMENT
    : CREDIT_TX_TYPES.DEBT;
}

const MODAL_TITLES = {
  [COLLECTIONS.CREDIT_TRANSACTIONS]: 'تعديل عملية الكريدي',
  [COLLECTIONS.SUPPLIER_INVOICES]: 'تعديل فاتورة المورد',
  [COLLECTIONS.EXPENSES]: 'تعديل المصروف',
  [COLLECTIONS.SHIFT_CLOSINGS]: 'تعديل إغلاق المناوبة',
};

/**
 * Owner-only modal for editing any transaction card in the Home screen activity feed.
 * Renders nothing for non-owner roles.
 */
export function ActivityEditModal({
  open,
  entry,
  isOwner,
  isOrphanedCredit = false,
  profile,
  onClose,
}) {
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const [error, setError] = useState('');

  // Credit transaction fields
  const [txType, setTxType] = useState(CREDIT_TX_TYPES.DEBT);
  const [txAmount, setTxAmount] = useState('');
  const [txDueDate, setTxDueDate] = useState('');
  const [txNote, setTxNote] = useState('');

  // Supplier invoice fields
  const [supplierName, setSupplierName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [supplierNote, setSupplierNote] = useState('');

  // Expense fields
  const [expenseCategory, setExpenseCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseNote, setExpenseNote] = useState('');

  // Shift closing fields
  const [cashInDrawer, setCashInDrawer] = useState('');
  const [shiftNote, setShiftNote] = useState('');

  useEffect(() => {
    if (!open || !entry) return;
    setError('');
    const raw = entry.raw || {};

    if (entry.collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
      setTxType(normalizeTxType(raw.type));
      setTxAmount(String(raw.amount ?? entry.amount ?? ''));
      setTxDueDate(raw.dueDate || '');
      setTxNote(raw.note || '');
    } else if (entry.collection === COLLECTIONS.SUPPLIER_INVOICES) {
      const total =
        typeof raw.totalAmount === 'number' ? raw.totalAmount : Number(raw.amount) || 0;
      const paid =
        typeof raw.paidAmount === 'number' ? raw.paidAmount : raw.paid ? total : 0;
      setSupplierName(raw.supplierName || entry.title || '');
      setTotalAmount(String(total));
      setPaidAmount(String(paid));
      setSupplierNote(raw.note || '');
    } else if (entry.collection === COLLECTIONS.EXPENSES) {
      const cat = raw.category || raw.title || EXPENSE_CATEGORIES[0];
      setExpenseCategory(EXPENSE_CATEGORIES.includes(cat) ? cat : 'متفرقات');
      setExpenseAmount(String(raw.amount ?? entry.amount ?? ''));
      setExpenseNote(raw.note || '');
    } else if (entry.collection === COLLECTIONS.SHIFT_CLOSINGS) {
      const cash =
        typeof raw.cashInDrawer === 'number'
          ? raw.cashInDrawer
          : Number(raw.cashCounted) || 0;
      setCashInDrawer(String(cash));
      setShiftNote(raw.note || '');
    }
  }, [open, entry]);

  useEffect(() => {
    if (!open || !isOwner || !entry) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isOwner, entry, isSubmitting, onClose]);

  if (!open || !isOwner || !entry) return null;

  const previewRemaining = computeRemainingDebt(
    totalAmount,
    paidAmount === '' ? 0 : paidAmount
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isOwner) return;

    await runWithLock(async () => {
      setError('');
      try {
        if (entry.collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
          await updateCreditTransaction({
            transactionId: entry.docId,
            type: txType,
            amount: Number(txAmount),
            dueDate: txDueDate,
            note: txNote,
            profile,
          });
          await triggerLightHaptic();
          showToast({
            message: isOrphanedCredit
              ? 'تم تعديل العملية بنجاح.'
              : 'تم تعديل العملية وإعادة حساب رصيد الزبون تلقائياً.',
            type: 'success',
          });
        } else if (entry.collection === COLLECTIONS.SUPPLIER_INVOICES) {
          await updateSupplierInvoice({
            invoiceId: entry.docId,
            supplierName,
            totalAmount,
            paidAmount: paidAmount === '' ? 0 : paidAmount,
            note: supplierNote,
            profile,
          });
          await triggerLightHaptic();
          showToast({
            message: 'تم تعديل فاتورة المورد وإعادة حساب الدين المتبقي بنجاح.',
            type: 'success',
          });
        } else if (entry.collection === COLLECTIONS.EXPENSES) {
          await updateExpense({
            expenseId: entry.docId,
            category: expenseCategory,
            amount: expenseAmount,
            note: expenseNote,
            profile,
          });
          await triggerLightHaptic();
          showToast({ message: 'تم تعديل المصروف بنجاح.', type: 'success' });
        } else if (entry.collection === COLLECTIONS.SHIFT_CLOSINGS) {
          await updateShiftClosing({
            shiftId: entry.docId,
            cashInDrawer,
            note: shiftNote,
            profile,
          });
          await triggerLightHaptic();
          showToast({
            message: 'تم تعديل سجل إغلاق المناوبة وإعادة حساب الصافي بنجاح.',
            type: 'success',
          });
        }
        onClose?.();
      } catch (err) {
        const msg = err.message || 'تعذّر حفظ التعديلات.';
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
      aria-labelledby="activity-edit-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe max-h-[92vh] overflow-y-auto space-y-3.5 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3
              id="activity-edit-modal-title"
              className="text-base font-extrabold text-slate-900 dark:text-slate-50 truncate"
            >
              {MODAL_TITLES[entry.collection] || 'تعديل العملية'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {entry.title}
            </p>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="إغلاق نافذة التعديل"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isOrphanedCredit && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
            حساب الزبون مرتبط غير موجود (محذوف مسبقاً) — سيتم تحديث سجل العملية فقط.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          {entry.collection === COLLECTIONS.CREDIT_TRANSACTIONS && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTxType(CREDIT_TX_TYPES.DEBT)}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border transition ${
                    txType === CREDIT_TX_TYPES.DEBT
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  دين جديد
                </button>
                <button
                  type="button"
                  onClick={() => setTxType(CREDIT_TX_TYPES.PAYMENT)}
                  className={`min-h-[44px] rounded-xl text-xs font-bold border transition ${
                    txType === CREDIT_TX_TYPES.PAYMENT
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  تسديد
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="feed-edit-tx-amount"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    المبلغ ({APP_CONFIG.CURRENCY}) *
                  </label>
                  <input
                    id="feed-edit-tx-amount"
                    type="number"
                    inputMode="decimal"
                    dir="ltr"
                    min="1"
                    step="any"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                  />
                </div>
                <div>
                  <label
                    htmlFor="feed-edit-tx-date"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    موعد التسديد
                  </label>
                  <input
                    id="feed-edit-tx-date"
                    type="date"
                    dir="ltr"
                    value={txDueDate}
                    onChange={(e) => setTxDueDate(e.target.value)}
                    className="w-full min-h-[48px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left text-xs"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="feed-edit-tx-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  ملاحظة
                </label>
                <input
                  id="feed-edit-tx-note"
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  maxLength={300}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {entry.collection === COLLECTIONS.SUPPLIER_INVOICES && (
            <>
              <div>
                <label
                  htmlFor="feed-edit-supplier-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  اسم المورد *
                </label>
                <input
                  id="feed-edit-supplier-name"
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  maxLength={120}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="feed-edit-supplier-total"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    الإجمالي ({APP_CONFIG.CURRENCY}) *
                  </label>
                  <input
                    id="feed-edit-supplier-total"
                    type="number"
                    inputMode="decimal"
                    dir="ltr"
                    min="1"
                    step="any"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                  />
                </div>
                <div>
                  <label
                    htmlFor="feed-edit-supplier-paid"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    المدفوع ({APP_CONFIG.CURRENCY})
                  </label>
                  <input
                    id="feed-edit-supplier-paid"
                    type="number"
                    inputMode="decimal"
                    dir="ltr"
                    min="0"
                    step="any"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-bold text-amber-900 dark:text-amber-200">
                  المتبقي بعد التعديل:
                </span>
                <MoneyAmount
                  amount={previewRemaining}
                  className="text-sm text-amber-800 dark:text-amber-300"
                />
              </div>

              <div>
                <label
                  htmlFor="feed-edit-supplier-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  ملاحظات
                </label>
                <input
                  id="feed-edit-supplier-note"
                  type="text"
                  value={supplierNote}
                  onChange={(e) => setSupplierNote(e.target.value)}
                  maxLength={300}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {entry.collection === COLLECTIONS.EXPENSES && (
            <>
              <div>
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">الفئة</p>
                <div className="flex flex-wrap gap-2">
                  {EXPENSE_CATEGORIES.map((cat) => {
                    const selected = expenseCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setExpenseCategory(cat)}
                        className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold border transition ${
                          selected
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="feed-edit-expense-amount"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  المبلغ ({APP_CONFIG.CURRENCY}) *
                </label>
                <input
                  id="feed-edit-expense-amount"
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min="1"
                  step="any"
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                />
              </div>

              <div>
                <label
                  htmlFor="feed-edit-expense-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  تفاصيل
                </label>
                <input
                  id="feed-edit-expense-note"
                  type="text"
                  value={expenseNote}
                  onChange={(e) => setExpenseNote(e.target.value)}
                  maxLength={300}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {entry.collection === COLLECTIONS.SHIFT_CLOSINGS && (
            <>
              <div>
                <label
                  htmlFor="feed-edit-shift-cash"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  النقد المعدود في الدرج ({APP_CONFIG.CURRENCY}) *
                </label>
                <input
                  id="feed-edit-shift-cash"
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min="0"
                  step="any"
                  value={cashInDrawer}
                  onChange={(e) => setCashInDrawer(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                />
              </div>

              <div>
                <label
                  htmlFor="feed-edit-shift-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  ملاحظات المناوبة
                </label>
                <input
                  id="feed-edit-shift-note"
                  type="text"
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  maxLength={300}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{isSubmitting ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
