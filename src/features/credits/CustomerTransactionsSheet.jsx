import { useState } from 'react';
import { X, Flag, MessageCircle, Lock, Send, Save } from 'lucide-react';
import { APP_CONFIG, CREDIT_TX_TYPES, ROLES } from '../../config/appConfig';
import { MoneyAmount, OperationDateTime, PhoneNumber } from '../../components/ui/LtrValue';
import { EmptyState } from '../../components/ui/EmptyState';
import { StaffAttributionBadge } from '../../components/ui/StaffAttributionBadge';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { OwnerRecordActions } from '../../components/ui/OwnerRecordActions';
import { useToast } from '../../components/ui/ToastContext';
import { useBranding } from '../../context/BrandingContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import {
  deleteCreditTransaction,
  submitCorrectionRequest,
  updateCreditTransaction,
} from './creditService';
import { buildWhatsAppReminderUrl } from './creditUtils';

function normalizeTxType(rawType) {
  return rawType === CREDIT_TX_TYPES.PAYMENT || rawType === 'payment'
    ? CREDIT_TX_TYPES.PAYMENT
    : CREDIT_TX_TYPES.DEBT;
}

export function CustomerTransactionsSheet({
  open,
  onClose,
  customer,
  transactions = [],
  profile,
}) {
  const { showToast } = useToast();
  const { storeName } = useBranding();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const [correctingTxId, setCorrectingTxId] = useState(null);
  const [reason, setReason] = useState('');

  // Owner-only inline edit & delete state
  const [editingTxId, setEditingTxId] = useState(null);
  const [editType, setEditType] = useState(CREDIT_TX_TYPES.DEBT);
  const [editAmount, setEditAmount] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [deletingTx, setDeletingTx] = useState(null);

  if (!open || !customer) return null;

  const isOwner = profile?.role === ROLES.OWNER;
  const isStaff = profile?.role === ROLES.STAFF;
  const customerTxs = transactions.filter((tx) => tx.customerId === customer.id);
  const waUrl = buildWhatsAppReminderUrl({
    phone: customer.phone,
    fullName: customer.fullName || customer.customerName,
    currentBalance: customer.currentBalance || 0,
    nextDueDate: customer.nextDueDate,
    storeName,
    transactions: customerTxs,
  });

  const handleSendCorrection = async (e, txId) => {
    e.preventDefault();
    await runWithLock(async () => {
      try {
        await submitCorrectionRequest({
          targetDocId: txId,
          reason,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: 'تم إرسال طلب التصحيح إلى المالك للمراجعة.',
          type: 'success',
        });
        setCorrectingTxId(null);
        setReason('');
      } catch (err) {
        showToast({ message: err.message || 'تعذّر إرسال طلب التصحيح.', type: 'error' });
      }
    });
  };

  const handleStartEdit = (tx) => {
    if (!isOwner) return;
    setEditingTxId(tx.id);
    setEditType(normalizeTxType(tx.type));
    setEditAmount(String(tx.amount ?? ''));
    setEditDueDate(tx.dueDate || '');
    setEditNote(tx.note || '');
  };

  const handleSaveEdit = async (e, txId) => {
    e.preventDefault();
    if (!isOwner) return;
    await runWithLock(async () => {
      try {
        await updateCreditTransaction({
          transactionId: txId,
          type: editType,
          amount: Number(editAmount),
          dueDate: editDueDate,
          note: editNote,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: 'تم تعديل العملية وإعادة حساب رصيد الزبون تلقائياً.',
          type: 'success',
        });
        setEditingTxId(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر تعديل العملية.', type: 'error' });
      }
    });
  };

  const handleConfirmDeleteTx = async () => {
    if (!deletingTx?.id || !isOwner) return;
    await runWithLock(async () => {
      try {
        await deleteCreditTransaction({
          transactionId: deletingTx.id,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: 'تم حذف العملية وإعادة حساب رصيد الزبون تلقائياً.',
          type: 'success',
        });
        setDeletingTx(null);
        if (editingTxId === deletingTx.id) {
          setEditingTxId(null);
        }
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف العملية.', type: 'error' });
      }
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-history-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3
              id="customer-history-title"
              className="text-lg font-extrabold text-slate-900 dark:text-slate-50 truncate"
            >
              سجل عمليات: {customer.fullName || customer.customerName}
            </h3>
            <div className="flex items-center gap-3 mt-1 text-xs text-slate-500 dark:text-slate-400">
              {customer.phone && <PhoneNumber value={customer.phone} />}
              <span>•</span>
              <MoneyAmount
                amount={customer.currentBalance || 0}
                className="text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق السجل"
            className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-3 flex items-center justify-between gap-2">
          {isStaff && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-2.5 py-1.5 rounded-lg">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>السجل محمي — اطلب التصحيح عند الخطأ</span>
            </span>
          )}

          {customer.phone && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[48px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0 ms-auto"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              <span>تذكير واتساب</span>
            </a>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 py-1">
          {customerTxs.length === 0 ? (
            <EmptyState
              title="لا توجد عمليات مسجلة لهذا الزبون"
              description="ستظهر هنا كل عمليات الدين والتسديد بشكل فوري ومحمي."
            />
          ) : (
            customerTxs.map((tx) => {
              const isPayment = tx.type === CREDIT_TX_TYPES.PAYMENT || tx.type === 'payment';
              const isEditingThis = isOwner && editingTxId === tx.id;

              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2"
                >
                  {isEditingThis ? (
                    <form
                      onSubmit={(e) => handleSaveEdit(e, tx.id)}
                      className="space-y-2.5"
                      noValidate
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setEditType(CREDIT_TX_TYPES.DEBT)}
                          className={`min-h-[44px] rounded-xl text-xs font-bold border transition ${
                            editType === CREDIT_TX_TYPES.DEBT
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          دين جديد
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditType(CREDIT_TX_TYPES.PAYMENT)}
                          className={`min-h-[44px] rounded-xl text-xs font-bold border transition ${
                            editType === CREDIT_TX_TYPES.PAYMENT
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          تسديد
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`edit-tx-amount-${tx.id}`}
                            className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                          >
                            المبلغ ({APP_CONFIG.CURRENCY})
                          </label>
                          <input
                            id={`edit-tx-amount-${tx.id}`}
                            type="number"
                            inputMode="decimal"
                            dir="ltr"
                            min="1"
                            step="any"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold text-sm"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`edit-tx-date-${tx.id}`}
                            className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                          >
                            موعد التسديد
                          </label>
                          <input
                            id={`edit-tx-date-${tx.id}`}
                            type="date"
                            dir="ltr"
                            value={editDueDate}
                            onChange={(e) => setEditDueDate(e.target.value)}
                            className="w-full min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left text-xs"
                          />
                        </div>
                      </div>

                      <input
                        type="text"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        placeholder="ملاحظة (اختياري)"
                        aria-label="ملاحظة العملية"
                        maxLength={300}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isSubmitting ? 'جاري الحفظ...' : 'حفظ التعديل'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => setEditingTxId(null)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs"
                        >
                          إلغاء
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span
                            className={`inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
                              isPayment
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {isPayment ? 'تسديد' : 'دين جديد'}
                          </span>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                            {tx.note || 'بدون ملاحظة'}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <StaffAttributionBadge record={tx} isOwner={isOwner} />
                            <OperationDateTime
                              value={tx.createdAt}
                              className="text-[11px] text-slate-400 dark:text-slate-500"
                            />
                          </div>
                        </div>

                        <MoneyAmount
                          amount={tx.amount}
                          className={
                            isPayment
                              ? 'text-base text-emerald-600 dark:text-emerald-400 shrink-0'
                              : 'text-base text-amber-700 dark:text-amber-400 shrink-0'
                          }
                        />
                      </div>

                      {isOwner && (
                        <OwnerRecordActions
                          isOwner={isOwner}
                          itemLabel={isPayment ? 'عملية التسديد' : 'عملية الدين'}
                          onEdit={() => handleStartEdit(tx)}
                          onDelete={() => setDeletingTx(tx)}
                          className="pt-2 border-t border-slate-200/70 dark:border-slate-800 justify-end"
                        />
                      )}

                      {isStaff && (
                        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          {correctingTxId === tx.id ? (
                            <form
                              onSubmit={(e) => handleSendCorrection(e, tx.id)}
                              className="space-y-2 pt-1"
                            >
                              <input
                                type="text"
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="اكتب سبب طلب التصحيح للمالك..."
                                maxLength={400}
                                className="w-full min-h-[48px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={isSubmitting}
                                  className="flex-1 min-h-[48px] rounded-xl bg-amber-600 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>{isSubmitting ? 'جاري الحفظ...' : 'إرسال للمالك'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCorrectingTxId(null);
                                    setReason('');
                                  }}
                                  className="min-h-[48px] px-3.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectingTxId(tx.id);
                                setReason('');
                              }}
                              className="min-h-[48px] w-full rounded-xl text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center justify-center gap-1.5 transition"
                            >
                              <Flag className="w-4 h-4" aria-hidden="true" />
                              <span>طلب تصحيح</span>
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deletingTx)}
        title="تأكيد حذف العملية"
        message={`هل أنت متأكد من حذف عملية ${deletingTx?.type === CREDIT_TX_TYPES.PAYMENT || deletingTx?.type === 'payment' ? 'التسديد' : 'الدين'} بقيمة ${deletingTx?.amount ?? 0} ${APP_CONFIG.CURRENCY}؟ سيتم إعادة حساب رصيد الزبون تلقائياً.`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isSubmitting}
        onConfirm={handleConfirmDeleteTx}
        onCancel={() => setDeletingTx(null)}
      />
    </div>
  );
}
