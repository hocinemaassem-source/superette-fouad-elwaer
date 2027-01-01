import { useState } from 'react';
import { X, Flag, MessageCircle, Lock, Send } from 'lucide-react';
import { CREDIT_TX_TYPES, ROLES } from '../../config/appConfig';
import { MoneyAmount, PhoneNumber } from '../../components/ui/LtrValue';
import { EmptyState } from '../../components/ui/EmptyState';
import { StaffAttributionBadge } from '../../components/ui/StaffAttributionBadge';
import { useToast } from '../../components/ui/ToastContext';
import { useBranding } from '../../context/BrandingContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { submitCorrectionRequest } from './creditService';
import { buildWhatsAppReminderUrl, toDateSafe } from './creditUtils';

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
              const dt = toDateSafe(tx.createdAt);
              const dateLabel = dt
                ? dt.toLocaleDateString('ar-DZ', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  })
                : '';

              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2"
                >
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
                        {dateLabel && (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            {dateLabel}
                          </span>
                        )}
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
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
