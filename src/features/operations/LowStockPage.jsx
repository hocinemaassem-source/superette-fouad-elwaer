import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, PlusCircle } from 'lucide-react';
import { COLLECTIONS, ROLES } from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { CardSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { createLowStockItem, markLowStockPurchased } from './operationsService';
import { LOW_STOCK_URGENCIES } from './operationsUtils';

export function LowStockPage({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const markingRef = useRef(false);

  const lowStockQuery = useFirestoreCollection(COLLECTIONS.LOW_STOCK, {
    maxItems: 100,
    orderField: 'createdAt',
  });

  const [itemName, setItemName] = useState('');
  const [urgency, setUrgency] = useState(LOW_STOCK_URGENCIES.URGENT);
  const [note, setNote] = useState('');
  const [markingId, setMarkingId] = useState('');
  const [formError, setFormError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setFormError('');
      try {
        await createLowStockItem({
          itemName,
          urgency,
          note,
          profile,
          storeName,
        });
        await triggerLightHaptic();
        setItemName('');
        setNote('');
        showToast({ message: 'تم إرسال تنبيه النقص إلى المالك فوراً.', type: 'success' });
      } catch (err) {
        const msg = err.message || 'تعذّر تسجيل النقص.';
        setFormError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleMarkPurchased = async (itemId) => {
    if (markingRef.current) return;
    markingRef.current = true;
    setMarkingId(itemId);
    try {
      await markLowStockPurchased(itemId);
      await triggerLightHaptic();
      showToast({ message: 'تم تحديد المنتج كـ «تم الشراء».', type: 'success' });
    } catch {
      showToast({ message: 'تعذّر تحديث حالة المنتج.', type: 'error' });
    } finally {
      markingRef.current = false;
      setMarkingId('');
    }
  };

  const activeItems = lowStockQuery.items.filter((item) => item.resolved !== true);
  const isLoading = lowStockQuery.loading && lowStockQuery.items.length === 0;

  return (
    <div className="space-y-4">
      {/* Quick Low-Stock Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
        noValidate
      >
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
          <PlusCircle className="w-5 h-5 text-amber-600" aria-hidden="true" />
          <span>سلعة قريب تخلص</span>
        </h2>

        {formError && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
          >
            {formError}
          </div>
        )}

        <div>
          <label
            htmlFor="low-stock-item-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            اسم السلعة الناقصة *
          </label>
          <input
            id="low-stock-item-input"
            type="text"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="مثال: زيت إيليو 5 لتر / حليب كونديا"
            maxLength={120}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[LOW_STOCK_URGENCIES.URGENT, LOW_STOCK_URGENCIES.NORMAL].map((u) => {
            const active = urgency === u;
            return (
              <button
                key={u}
                type="button"
                onClick={() => setUrgency(u)}
                className={`min-h-[48px] rounded-xl text-xs font-extrabold border transition ${
                  active
                    ? u === LOW_STOCK_URGENCIES.URGENT
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {u}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="ملاحظة سريعة (اختياري)"
          maxLength={300}
          aria-label="ملاحظة النقص"
          className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[52px] rounded-2xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-extrabold text-base transition"
        >
          {isSubmitting ? 'جاري الحفظ...' : 'إبلاغ عن نقص السلعة'}
        </button>
      </form>

      {/* Live Shopping Checklist */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
            قائمة المشتريات المطلوبة
          </h3>
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
            {activeItems.length}
          </span>
        </div>

        {isLoading ? (
          <CardSkeleton count={3} />
        ) : lowStockQuery.error ? (
          <ErrorBanner message={lowStockQuery.error} onRetry={lowStockQuery.retry} />
        ) : activeItems.length === 0 ? (
          <EmptyState
            icon={AlertCircle}
            title="لا توجد نواقص حالياً"
            description="كل السلع الأساسية متوفرة ولا توجد تنبيهات مفتوحة."
          />
        ) : (
          <ul className="space-y-2.5">
            {activeItems.map((item) => {
              const isUrgent = item.urgency === LOW_STOCK_URGENCIES.URGENT;
              return (
                <li
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {item.itemName}
                      </p>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                          isUrgent
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {item.urgency || LOW_STOCK_URGENCIES.NORMAL}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {item.note || `بواسطة: ${item.createdByName || 'الموظف'}`}
                    </p>
                  </div>

                  {isOwner && (
                    <button
                      type="button"
                      disabled={markingId === item.id}
                      onClick={() => handleMarkPurchased(item.id)}
                      className="min-h-[48px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>تم الشراء</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
