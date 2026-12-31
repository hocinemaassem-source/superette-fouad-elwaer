import { useState } from 'react';
import {
  Wallet,
  Truck,
  Calculator,
  AlertCircle,
  ClipboardCheck,
  Palette,
  DatabaseBackup,
  ArrowRight,
  ChevronLeft,
  CheckCircle2,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { COLLECTIONS, SETTINGS_DOCS } from '../../config/appConfig';
import { db, isFirebaseConfigured } from '../../firebase/config';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { CardSkeleton, StatSkeleton } from '../ui/LoadingSkeleton';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { MoneyAmount, PhoneNumber } from '../ui/LtrValue';
import { BrandingSettingsView } from '../branding/BrandingSettingsView';
import { useToast } from '../ui/ToastContext';

export function OwnerDashboardView({ onNavigate }) {
  const credits = useFirestoreCollection(COLLECTIONS.CREDIT_TRANSACTIONS, { maxItems: 50 });
  const expenses = useFirestoreCollection(COLLECTIONS.EXPENSES, { maxItems: 50 });
  const lowStock = useFirestoreCollection(COLLECTIONS.LOW_STOCK, { maxItems: 50 });
  const corrections = useFirestoreCollection(COLLECTIONS.CORRECTION_REQUESTS, { maxItems: 50 });

  const isLoading =
    credits.loading || expenses.loading || lowStock.loading || corrections.loading;
  const firstError =
    credits.error || expenses.error || lowStock.error || corrections.error;

  const handleRetryAll = () => {
    credits.retry();
    expenses.retry();
    lowStock.retry();
    corrections.retry();
  };

  const totalCredits = credits.items.reduce((sum, item) => {
    const amount = Number(item.amount) || 0;
    const isPayment = item.type === 'PAYMENT' || item.type === 'payment';
    return isPayment ? sum - amount : sum + amount;
  }, 0);

  const totalExpenses = expenses.items.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );

  const pendingCorrections = corrections.items.filter(
    (item) => item.status === 'pending'
  ).length;

  return (
    <div className="space-y-4">
      <section>
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 mb-3">
          ملخص المتابعة الفورية
        </h2>

        {isLoading ? (
          <StatSkeleton count={4} />
        ) : firstError ? (
          <ErrorBanner message={firstError} onRetry={handleRetryAll} />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('credits')}
              className="min-h-[92px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  صافي الديون
                </span>
                <Wallet className="w-5 h-5" aria-hidden="true" />
              </div>
              <MoneyAmount
                amount={totalCredits}
                className="text-lg text-slate-900 dark:text-slate-50"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('cash')}
              className="min-h-[92px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  المصاريف المسجلة
                </span>
                <Calculator className="w-5 h-5" aria-hidden="true" />
              </div>
              <MoneyAmount
                amount={totalExpenses}
                className="text-lg text-slate-900 dark:text-slate-50"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('more', 'low_stock')}
              className="min-h-[92px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-amber-600 dark:text-amber-400">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  نواقص المحل
                </span>
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="text-xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {lowStock.items.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('more', 'corrections')}
              className="min-h-[92px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 text-start flex flex-col justify-between active:scale-[0.98] transition"
            >
              <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  طلبات التصحيح
                </span>
                <ClipboardCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="text-xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {pendingCorrections}
              </span>
            </button>
          </div>
        )}
      </section>

      <section className="rounded-2xl bg-emerald-600 text-white p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-extrabold">هوية وشعار المتجر</p>
          <p className="text-xs text-emerald-100 mt-0.5">
            خصّص اسم السوبيرات والشعار الظاهر للموظفين.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('more', 'branding')}
          className="min-h-[48px] px-4 rounded-xl bg-white/15 hover:bg-white/25 font-bold text-xs shrink-0 transition"
        >
          تخصيص
        </button>
      </section>
    </div>
  );
}

export function OwnerCollectionView({
  collectionName,
  title,
  emptyTitle,
  emptyDescription,
  icon,
}) {
  const { items, loading, error, retry } = useFirestoreCollection(collectionName, {
    maxItems: 50,
  });

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">{title}</h2>
        {!loading && !error && (
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
            {items.length}
          </span>
        )}
      </div>

      {loading ? (
        <CardSkeleton count={3} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={retry} />
      ) : items.length === 0 ? (
        <EmptyState icon={icon} title={emptyTitle} description={emptyDescription} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((item) => {
            const numericValue =
              typeof item.amount === 'number'
                ? item.amount
                : typeof item.cashCounted === 'number'
                  ? item.cashCounted
                  : null;
            const rowTitle =
              item.customerName ||
              item.supplierName ||
              item.itemName ||
              item.reason ||
              item.title ||
              (typeof item.cashCounted === 'number' ? 'إغلاق مناوبة' : 'سجل جديد');

            return (
              <li
                key={item.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {rowTitle}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.note || item.createdByName || 'مسجّل في النظام'}
                  </p>
                  {item.phone && (
                    <PhoneNumber
                      value={item.phone}
                      className="text-xs text-emerald-700 dark:text-emerald-400 mt-1"
                    />
                  )}
                </div>

                {numericValue !== null && (
                  <MoneyAmount
                    amount={numericValue}
                    className={
                      item.type === 'payment'
                        ? 'text-sm text-emerald-600 dark:text-emerald-400'
                        : 'text-sm text-slate-900 dark:text-slate-100'
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function OwnerMoreView({ initialSubView = null }) {
  const [subView, setSubView] = useState(initialSubView);
  const [checkingSync, setCheckingSync] = useState(false);
  const { showToast } = useToast();

  const handleCheckSync = async () => {
    if (!isFirebaseConfigured || !db) {
      showToast({
        message: 'اتصال Firebase غير مهيأ. يرجى التحقق من متغيرات البيئة.',
        type: 'error',
      });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast({
        message: 'أنت حالياً دون اتصال بالإنترنت — البيانات محفوظة محلياً وستُزامَن تلقائياً.',
        type: 'info',
      });
      return;
    }

    setCheckingSync(true);
    try {
      const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.BRANDING));
      const source = snap.metadata.fromCache ? 'الذاكرة المحلية (بانتظار المزامنة)' : 'السحابة (متصل)';
      showToast({
        message: `حالة المزامنة: ${source}.`,
        type: snap.metadata.fromCache ? 'info' : 'success',
      });
    } catch {
      showToast({
        message: 'تعذّر التحقق من السحابة حالياً. البيانات تبقى محفوظة محلياً.',
        type: 'error',
      });
    } finally {
      setCheckingSync(false);
    }
  };

  if (subView) {
    const titles = {
      low_stock: 'قائمة النواقص',
      corrections: 'طلبات التصحيح والمراجعة',
      branding: 'الشعار وهوية المتجر',
      backups: 'النسخ الاحتياطي للبيانات',
    };

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setSubView(null)}
          className="min-h-[48px] px-3 -ms-2 rounded-xl inline-flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition"
        >
          <ArrowRight className="w-5 h-5" aria-hidden="true" />
          <span>العودة إلى القائمة</span>
        </button>

        <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
          {titles[subView]}
        </h2>

        {subView === 'branding' && <BrandingSettingsView />}

        {subView === 'low_stock' && (
          <OwnerCollectionView
            collectionName={COLLECTIONS.LOW_STOCK}
            title="المنتجات المبلّغ عن نقصها"
            emptyTitle="لا توجد نواقص مسجلة"
            emptyDescription="عندما يبلّغ الموظف عن منتج شارف على النفاد سيظهر هنا فوراً."
            icon={AlertCircle}
          />
        )}

        {subView === 'corrections' && (
          <OwnerCollectionView
            collectionName={COLLECTIONS.CORRECTION_REQUESTS}
            title="طلبات التصحيح المعلّقة"
            emptyTitle="لا توجد طلبات تصحيح"
            emptyDescription="كل السجلات مطابقة ولا توجد طلبات تعديل بانتظار موافقتك."
            icon={CheckCircle2}
          />
        )}

        {subView === 'backups' && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              تُحفظ جميع بياناتك تلقائياً في سحابة Firestore مع تخزين محلي مؤقت للعمل بدون إنترنت.
              يمكنك التحقق من حالة الاتصال والمزامنة الفعلية الآن.
            </p>
            <button
              type="button"
              disabled={checkingSync}
              onClick={handleCheckSync}
              className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-sm transition"
            >
              {checkingSync ? 'جاري الفحص...' : 'فحص حالة المزامنة'}
            </button>
          </div>
        )}
      </div>
    );
  }

  const menuItems = [
    {
      id: 'low_stock',
      label: 'قائمة النواقص',
      desc: 'المنتجات التي تحتاج إعادة تموين',
      icon: AlertCircle,
      accent: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50',
    },
    {
      id: 'corrections',
      label: 'طلبات التصحيح',
      desc: 'مراجعة واعتماد طلبات تعديل السجلات',
      icon: ClipboardCheck,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
    },
    {
      id: 'branding',
      label: 'الهوية والشعار',
      desc: 'تغيير اسم السوبيرات والشعار المخصص',
      icon: Palette,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
    },
    {
      id: 'backups',
      label: 'النسخ الاحتياطي',
      desc: 'حالة التخزين السحابي والمحلي',
      icon: DatabaseBackup,
      accent: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800',
    },
  ];

  return (
    <div className="space-y-2.5">
      <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 mb-2">
        إدارة وإعدادات المالك
      </h2>
      {menuItems.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubView(item.id)}
            className="w-full min-h-[68px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center gap-3 text-start active:scale-[0.99] transition"
          >
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${item.accent}`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{item.label}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
            </div>
            <ChevronLeft className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
