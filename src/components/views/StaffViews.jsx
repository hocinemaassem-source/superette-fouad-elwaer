import { useState } from 'react';
import {
  PlusCircle,
  Wallet,
  Banknote,
  Truck,
  Receipt,
  AlertCircle,
  Lock,
  Send,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import { APP_CONFIG, COLLECTIONS } from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useToast } from '../ui/ToastContext';
import { CardSkeleton } from '../ui/LoadingSkeleton';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { MoneyAmount } from '../ui/LtrValue';

const QUICK_ACTIONS = [
  {
    id: 'credit',
    label: 'تسجيل دين',
    collection: COLLECTIONS.CREDIT_TRANSACTIONS,
    icon: Wallet,
    needsAmount: true,
    fieldLabel: 'اسم الزبون',
    placeholder: 'مثال: محمد بن علي',
  },
  {
    id: 'payment',
    label: 'تسجيل دفعة',
    collection: COLLECTIONS.CREDIT_TRANSACTIONS,
    icon: Banknote,
    needsAmount: true,
    fieldLabel: 'اسم الزبون',
    placeholder: 'مثال: محمد بن علي',
  },
  {
    id: 'supplier',
    label: 'فاتورة مورد',
    collection: COLLECTIONS.SUPPLIER_INVOICES,
    icon: Truck,
    needsAmount: true,
    fieldLabel: 'اسم المورد',
    placeholder: 'مثال: موزع المشروبات',
  },
  {
    id: 'expense',
    label: 'مصروف يومي',
    collection: COLLECTIONS.EXPENSES,
    icon: Receipt,
    needsAmount: true,
    fieldLabel: 'سبب المصروف',
    placeholder: 'مثال: أكياس بلاستيكية / كهرباء',
  },
  {
    id: 'low_stock',
    label: 'تنبيه نقص',
    collection: COLLECTIONS.LOW_STOCK,
    icon: AlertCircle,
    needsAmount: false,
    fieldLabel: 'اسم المنتج الناقص',
    placeholder: 'مثال: حليب كونديا 1 لتر',
  },
];

/**
 * Staff Fast Add-Only Hub: strictly create-only (zero edit/delete controls).
 */
export function StaffQuickAddView() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [selectedAction, setSelectedAction] = useState(QUICK_ACTIONS[0]);
  const [labelValue, setLabelValue] = useState('');
  const [amountValue, setAmountValue] = useState('');
  const [noteValue, setNoteValue] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isFirebaseConfigured || !db) {
      showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
      return;
    }

    const cleanLabel = labelValue.trim();
    if (cleanLabel.length < 2) {
      showToast({ message: `يرجى إدخال ${selectedAction.fieldLabel}.`, type: 'error' });
      return;
    }

    let numericAmount = 0;
    if (selectedAction.needsAmount) {
      numericAmount = Number(amountValue);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        showToast({ message: 'يرجى إدخال مبلغ صحيح أكبر من الصفر.', type: 'error' });
        return;
      }
    }

    setSubmitting(true);
    try {
      const baseMeta = {
        createdBy: profile.uid,
        createdByName: profile.name,
        createdAt: serverTimestamp(),
        note: noteValue.trim(),
      };

      let payload = baseMeta;
      if (selectedAction.id === 'credit' || selectedAction.id === 'payment') {
        payload = {
          ...baseMeta,
          customerName: cleanLabel,
          type: selectedAction.id,
          amount: numericAmount,
        };
      } else if (selectedAction.id === 'supplier') {
        payload = {
          ...baseMeta,
          supplierName: cleanLabel,
          amount: numericAmount,
          paid: false,
        };
      } else if (selectedAction.id === 'expense') {
        payload = {
          ...baseMeta,
          title: cleanLabel,
          amount: numericAmount,
        };
      } else if (selectedAction.id === 'low_stock') {
        payload = {
          ...baseMeta,
          itemName: cleanLabel,
          resolved: false,
        };
      }

      await addDoc(collection(db, selectedAction.collection), payload);
      setLabelValue('');
      setAmountValue('');
      setNoteValue('');
      showToast({ message: `تم ${selectedAction.label} بنجاح.`, type: 'success' });
    } catch {
      showToast({
        message: 'تعذّر حفظ السجل. تحقق من الاتصال أو الصلاحيات.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
        <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>وضع الإضافة السريعة للموظف — السجلات المحفوظة محمية ضد التعديل أو الحذف.</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          const active = selectedAction.id === action.id;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => setSelectedAction(action)}
              className={`min-h-[54px] px-3.5 py-2.5 rounded-2xl border text-sm font-bold flex items-center gap-2.5 transition ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate">{action.label}</span>
            </button>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
      >
        <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
          <PlusCircle className="w-5 h-5 text-emerald-600" aria-hidden="true" />
          <span>{selectedAction.label}</span>
        </h3>

        <div>
          <label
            htmlFor="staff-entry-label"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            {selectedAction.fieldLabel}
          </label>
          <input
            id="staff-entry-label"
            type="text"
            value={labelValue}
            onChange={(e) => setLabelValue(e.target.value)}
            placeholder={selectedAction.placeholder}
            maxLength={120}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {selectedAction.needsAmount && (
          <div>
            <label
              htmlFor="staff-entry-amount"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              المبلغ ({APP_CONFIG.CURRENCY})
            </label>
            <input
              id="staff-entry-amount"
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              dir="ltr"
              value={amountValue}
              onChange={(e) => setAmountValue(e.target.value)}
              placeholder="0"
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="staff-entry-note"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            ملاحظة (اختياري)
          </label>
          <input
            id="staff-entry-note"
            type="text"
            value={noteValue}
            onChange={(e) => setNoteValue(e.target.value)}
            placeholder="تفاصيل إضافية إن وجدت"
            maxLength={250}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition"
        >
          <Send className="w-5 h-5" aria-hidden="true" />
          <span>{submitting ? 'جاري التسجيل...' : `حفظ ${selectedAction.label}`}</span>
        </button>
      </form>
    </div>
  );
}

export function StaffReadOnlyListView({
  collectionName,
  title,
  emptyTitle,
  emptyDescription,
  icon,
  onQuickAdd,
}) {
  const { items, loading, error, retry } = useFirestoreCollection(collectionName, {
    maxItems: 40,
  });

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">{title}</h2>
        <button
          type="button"
          onClick={onQuickAdd}
          className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 text-white font-bold text-xs inline-flex items-center gap-1.5"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>إضافة</span>
        </button>
      </div>

      {loading ? (
        <CardSkeleton count={3} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={retry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={icon}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel="إضافة أول سجل"
          onAction={onQuickAdd}
        />
      ) : (
        <ul className="space-y-2.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {item.customerName || item.title || item.itemName || 'سجل'}
                </p>
                {item.note && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.note}
                  </p>
                )}
              </div>
              {typeof item.amount === 'number' && (
                <MoneyAmount
                  amount={item.amount}
                  className="text-sm text-slate-900 dark:text-slate-100"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function StaffShiftCloseView() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [cashCounted, setCashCounted] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (!isFirebaseConfigured || !db) {
      showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
      return;
    }

    const numericCash = Number(cashCounted);
    if (!Number.isFinite(numericCash) || numericCash < 0) {
      showToast({ message: 'يرجى إدخال المبلغ الموجود في الصندوق بشكل صحيح.', type: 'error' });
      return;
    }

    setSubmitting(true);
    try {
      await addDoc(collection(db, COLLECTIONS.SHIFT_CLOSINGS), {
        cashCounted: numericCash,
        note: note.trim(),
        createdBy: profile.uid,
        createdByName: profile.name,
        createdAt: serverTimestamp(),
      });
      setCashCounted('');
      setNote('');
      showToast({ message: 'تم إغلاق المناوبة وإرسال التقرير للمالك.', type: 'success' });
    } catch {
      showToast({ message: 'تعذّر تسجيل إغلاق المناوبة.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleCloseShift}
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
    >
      <div>
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">
          إغلاق المناوبة اليومية
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          أدخل المبلغ الفعلي الموجود في الصندوق عند نهاية المناوبة. لا يمكن تعديله بعد الحفظ.
        </p>
      </div>

      <div>
        <label
          htmlFor="shift-cash-input"
          className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
        >
          الرصيد النقدي في الصندوق ({APP_CONFIG.CURRENCY})
        </label>
        <input
          id="shift-cash-input"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          dir="ltr"
          value={cashCounted}
          onChange={(e) => setCashCounted(e.target.value)}
          placeholder="0"
          className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      <div>
        <label
          htmlFor="shift-note-input"
          className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
        >
          ملاحظات نهاية المناوبة
        </label>
        <textarea
          id="shift-note-input"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder="أي ملاحظات حول الصندوق أو الفكة..."
          className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
      >
        {submitting ? 'جاري الإغلاق...' : 'تأكيد إغلاق المناوبة'}
      </button>
    </form>
  );
}
