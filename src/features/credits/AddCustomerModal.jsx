import { useEffect, useState } from 'react';
import { X, UserPlus, Pencil } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { createCustomer, updateCustomer } from './creditService';
import { isValidAlgerianPhone, normalizeAlgerianPhone } from './creditUtils';

export function AddCustomerModal({
  open,
  onClose,
  profile,
  defaultCreditLimit,
  customerToEdit = null,
}) {
  const isEditing = Boolean(customerToEdit?.id);
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [creditLimit, setCreditLimit] = useState(
    String(defaultCreditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT)
  );
  const [nextDueDate, setNextDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (customerToEdit) {
      setFullName(customerToEdit.fullName || customerToEdit.customerName || '');
      setPhone(customerToEdit.phone || '');
      setCreditLimit(
        String(customerToEdit.creditLimit || defaultCreditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT)
      );
      setNextDueDate(customerToEdit.nextDueDate || '');
      setNotes(customerToEdit.notes || '');
    } else {
      setFullName('');
      setPhone('');
      setCreditLimit(String(defaultCreditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT));
      setNextDueDate('');
      setNotes('');
    }
  }, [open, customerToEdit, defaultCreditLimit]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setError('');

      const cleanName = fullName.trim();
      const cleanPhone = normalizeAlgerianPhone(phone);
      const numericLimit = Number(creditLimit);

      if (cleanName.length < 2) {
        setError('يرجى إدخال الاسم الكامل للزبون.');
        return;
      }
      if (!isValidAlgerianPhone(cleanPhone)) {
        setError('رقم الهاتف الجزائري غير صالح (10 أرقام تبدأ بـ 05 أو 06 أو 07).');
        return;
      }
      if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
        setError('يرجى إدخال سقف كريدي صحيح أكبر من الصفر.');
        return;
      }

      try {
        if (isEditing) {
          await updateCustomer({
            customerId: customerToEdit.id,
            fullName: cleanName,
            phone: cleanPhone,
            creditLimit: numericLimit,
            nextDueDate,
            notes,
            profile,
          });
          await triggerLightHaptic();
          showToast({ message: `تم تحديث بيانات الزبون «${cleanName}» بنجاح.`, type: 'success' });
        } else {
          await createCustomer({
            fullName: cleanName,
            phone: cleanPhone,
            creditLimit: numericLimit,
            nextDueDate,
            notes,
            profile,
          });
          await triggerLightHaptic();
          showToast({ message: `تمت إضافة حساب الزبون «${cleanName}» بنجاح.`, type: 'success' });
        }
        onClose();
      } catch (err) {
        const msg = err.message || 'تعذّر حفظ حساب الزبون.';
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
      aria-labelledby="add-customer-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h3
            id="add-customer-title"
            className="text-lg font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2"
          >
            {isEditing ? (
              <Pencil className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            ) : (
              <UserPlus className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            )}
            <span>{isEditing ? 'تعديل بيانات الزبون' : 'إضافة زبون جديد'}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          <div>
            <label
              htmlFor="customer-full-name"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              الاسم الكامل *
            </label>
            <input
              id="customer-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="مثال: كريم بن يوسف"
              maxLength={120}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="customer-phone"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              رقم الهاتف (جزائري 10 أرقام: 05 / 06 / 07) *
            </label>
            <input
              id="customer-phone"
              type="tel"
              inputMode="numeric"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0555123456"
              maxLength={14}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="customer-credit-limit"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                سقف الكريدي ({APP_CONFIG.CURRENCY}) *
              </label>
              <input
                id="customer-credit-limit"
                type="number"
                inputMode="decimal"
                dir="ltr"
                min="1"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="customer-due-date"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                موعد التسديد القادم
              </label>
              <input
                id="customer-due-date"
                type="date"
                dir="ltr"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="customer-notes"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              ملاحظات (اختياري)
            </label>
            <input
              id="customer-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: يسدّد في بداية كل شهر"
              maxLength={300}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
          >
            {isSubmitting
              ? 'جاري الحفظ...'
              : isEditing
                ? 'حفظ التعديلات'
                : 'حفظ حساب الزبون'}
          </button>
        </form>
      </div>
    </div>
  );
}
