import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  UserPlus,
  MessageCircle,
  History,
  Wallet,
  Banknote,
  Shield,
  CalendarClock,
  AlertTriangle,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import {
  APP_CONFIG,
  COLLECTIONS,
  CREDIT_TX_TYPES,
  ROLES,
  SETTINGS_DOCS,
} from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useToast } from '../../components/ui/ToastContext';
import { CardSkeleton, StatSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { MoneyAmount, PhoneNumber } from '../../components/ui/LtrValue';
import { syncOwnerDueDateReminders } from '../../services/localNotifications';
import { updateCreditSettings } from './creditService';
import {
  buildWhatsAppReminderUrl,
  getCreditLimitStatus,
  isDueTodayOrOverdue,
  normalizeAlgerianPhone,
  sumTodaysPayments,
  sumTotalCredits,
} from './creditUtils';
import { AddCustomerModal } from './AddCustomerModal';
import { TransactionModal } from './TransactionModal';
import { CustomerTransactionsSheet } from './CustomerTransactionsSheet';

const FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'over_limit', label: 'فوق السقف' },
  { id: 'due', label: 'موعد التسديد اليوم أو متأخر' },
];

export function CreditLedgerPage({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;

  const { storeName } = useBranding();
  const { showToast } = useToast();

  const customersQuery = useFirestoreCollection(COLLECTIONS.CUSTOMERS, {
    maxItems: 200,
    orderField: 'createdAt',
  });
  const txQuery = useFirestoreCollection(COLLECTIONS.CREDIT_TRANSACTIONS, {
    maxItems: 200,
    orderField: 'createdAt',
  });

  const [creditSettings, setCreditSettings] = useState({
    strictLimit: false,
    defaultCreditLimit: APP_CONFIG.DEFAULT_CREDIT_LIMIT,
  });
  const [updatingStrict, setUpdatingStrict] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [txModalState, setTxModalState] = useState({
    open: false,
    customer: null,
    type: CREDIT_TX_TYPES.DEBT,
  });
  const [historyCustomer, setHistoryCustomer] = useState(null);

  // Listen to settings/credits (strictLimit)
  useEffect(() => {
    if (!isFirebaseConfigured || !db) return undefined;
    const settingsRef = doc(db, COLLECTIONS.SETTINGS, SETTINGS_DOCS.CREDITS);
    return onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setCreditSettings({
            strictLimit: Boolean(data.strictLimit),
            defaultCreditLimit:
              Number(data.defaultCreditLimit) || APP_CONFIG.DEFAULT_CREDIT_LIMIT,
          });
        }
      },
      () => {
        // Keep safe defaults if offline or not yet initialized
      }
    );
  }, []);

  // Sync Owner local 09:00 AM due-date notifications when customer list updates
  useEffect(() => {
    if (!isOwner || customersQuery.loading || customersQuery.items.length === 0) return;
    syncOwnerDueDateReminders(customersQuery.items);
  }, [isOwner, customersQuery.loading, customersQuery.items]);

  const totalCredits = useMemo(
    () => sumTotalCredits(customersQuery.items),
    [customersQuery.items]
  );

  const todaysPayments = useMemo(
    () => sumTodaysPayments(txQuery.items),
    [txQuery.items]
  );

  const filteredCustomers = useMemo(() => {
    const queryText = searchTerm.trim().toLowerCase();
    const queryPhone = normalizeAlgerianPhone(searchTerm);

    return customersQuery.items.filter((customer) => {
      const name = String(customer.fullName || customer.customerName || '').toLowerCase();
      const phone = normalizeAlgerianPhone(customer.phone || '');

      const matchesSearch =
        !queryText ||
        name.includes(queryText) ||
        (queryPhone && phone.includes(queryPhone));

      if (!matchesSearch) return false;

      if (activeFilter === 'over_limit') {
        const status = getCreditLimitStatus(
          customer.currentBalance || 0,
          customer.creditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT
        );
        return status.level === 'exceeded';
      }

      if (activeFilter === 'due') {
        return isDueTodayOrOverdue(customer.nextDueDate, customer.currentBalance || 0);
      }

      return true;
    });
  }, [customersQuery.items, searchTerm, activeFilter]);

  const handleToggleStrictLimit = async () => {
    setUpdatingStrict(true);
    try {
      const nextValue = !creditSettings.strictLimit;
      await updateCreditSettings({
        strictLimit: nextValue,
        defaultCreditLimit: creditSettings.defaultCreditLimit,
      });
      showToast({
        message: nextValue
          ? 'تم تفعيل السقف الصارم للموظفين.'
          : 'تم إلغاء السقف الصارم (وضع التحذير فقط).',
        type: 'success',
      });
    } catch (err) {
      showToast({ message: err.message || 'تعذّر تحديث إعداد السقف الصارم.', type: 'error' });
    } finally {
      setUpdatingStrict(false);
    }
  };

  const isLoading = customersQuery.loading && customersQuery.items.length === 0;
  const activeError = customersQuery.error || txQuery.error;

  return (
    <div className="space-y-4">
      {/* Compact Summary Header */}
      {isLoading ? (
        <StatSkeleton count={2} />
      ) : (
        <section
          aria-label="ملخص دفتر الكريدي"
          className="grid grid-cols-2 gap-3"
        >
          <div className="rounded-2xl bg-emerald-600 text-white p-3.5 shadow-sm">
            <p className="text-[11px] font-bold text-emerald-100">إجمالي الكريدي عند الزبائن</p>
            <div className="mt-1.5">
              <MoneyAmount amount={totalCredits} className="text-lg text-white" />
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              التسديدات المحصّلة اليوم
            </p>
            <div className="mt-1.5">
              <MoneyAmount
                amount={todaysPayments}
                className="text-lg text-emerald-700 dark:text-emerald-400"
              />
            </div>
          </div>
        </section>
      )}

      {/* Owner Strict Limit Toggle */}
      {isOwner && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shield className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                السقف الصارم للكريدي
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {creditSettings.strictLimit
                  ? 'مفعّل: يمنع الموظف من تجاوز سقف الزبون'
                  : 'غير مفعّل: يظهر تحذير للموظف عند التجاوز'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={creditSettings.strictLimit}
            disabled={updatingStrict}
            onClick={handleToggleStrictLimit}
            className={`min-h-[48px] px-3.5 rounded-xl text-xs font-extrabold transition shrink-0 ${
              creditSettings.strictLimit
                ? 'bg-rose-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {creditSettings.strictLimit ? 'مفعّل' : 'تفعيل'}
          </button>
        </div>
      )}

      {/* Search + Add Customer */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="بحث باسم الزبون أو رقم الهاتف..."
            aria-label="بحث في دفتر الكريدي"
            className="w-full min-h-[48px] ps-10 pe-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0 transition"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span>زبون جديد</span>
        </button>
      </div>

      {/* Quick Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => {
          const selected = activeFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id)}
              className={`min-h-[48px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                selected
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Customer List (All 5 UI States) */}
      {isLoading ? (
        <CardSkeleton count={3} />
      ) : activeError ? (
        <ErrorBanner
          message={activeError}
          onRetry={() => {
            customersQuery.retry();
            txQuery.retry();
          }}
        />
      ) : filteredCustomers.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={
            customersQuery.items.length === 0
              ? 'دفتر الكريدي فارغ حالياً'
              : 'لا توجد نتائج مطابقة للبحث'
          }
          description={
            customersQuery.items.length === 0
              ? 'أضف أول زبون لبدء متابعة الديون والتسديدات تلقائياً.'
              : 'جرّب تغيير كلمة البحث أو التصفية المختارة.'
          }
          actionLabel={customersQuery.items.length === 0 ? 'إضافة أول زبون' : ''}
          onAction={customersQuery.items.length === 0 ? () => setAddModalOpen(true) : null}
        />
      ) : (
        <ul className="space-y-3">
          {filteredCustomers.map((customer) => {
            const balance = Number(customer.currentBalance) || 0;
            const limit = Number(customer.creditLimit) || APP_CONFIG.DEFAULT_CREDIT_LIMIT;
            const limitStatus = getCreditLimitStatus(balance, limit);
            const dueFlag = isDueTodayOrOverdue(customer.nextDueDate, balance);
            const waUrl = buildWhatsAppReminderUrl({
              phone: customer.phone,
              fullName: customer.fullName || customer.customerName,
              currentBalance: balance,
              nextDueDate: customer.nextDueDate,
              storeName,
            });

            return (
              <li
                key={customer.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-extrabold text-base text-slate-900 dark:text-slate-50 truncate">
                        {customer.fullName || customer.customerName}
                      </h3>

                      {limitStatus.level === 'exceeded' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                          <AlertTriangle className="w-3 h-3" />
                          <span>فوق السقف ({limitStatus.percent}%)</span>
                        </span>
                      )}

                      {limitStatus.level === 'warning' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          <span>قريب من السقف ({limitStatus.percent}%)</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {customer.phone && <PhoneNumber value={customer.phone} />}
                      {customer.nextDueDate && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            dueFlag
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <CalendarClock className="w-3 h-3" />
                          <span dir="ltr">{customer.nextDueDate}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-end shrink-0">
                    <MoneyAmount
                      amount={balance}
                      className={
                        limitStatus.level === 'exceeded'
                          ? 'text-lg text-rose-600 dark:text-rose-400'
                          : limitStatus.level === 'warning'
                            ? 'text-lg text-amber-600 dark:text-amber-400'
                            : 'text-lg text-slate-900 dark:text-slate-50'
                      }
                    />
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      السقف: <MoneyAmount amount={limit} className="font-semibold" />
                    </p>
                  </div>
                </div>

                {/* Action Buttons (All 48px+ Touch Targets) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setTxModalState({
                        open: true,
                        customer,
                        type: CREDIT_TX_TYPES.DEBT,
                      })
                    }
                    className="min-h-[48px] px-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Wallet className="w-4 h-4" aria-hidden="true" />
                    <span>تسجيل دين</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setTxModalState({
                        open: true,
                        customer,
                        type: CREDIT_TX_TYPES.PAYMENT,
                      })
                    }
                    className="min-h-[48px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <Banknote className="w-4 h-4" aria-hidden="true" />
                    <span>تسديد</span>
                  </button>

                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                    <span>تذكير واتساب</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => setHistoryCustomer(customer)}
                    className="min-h-[48px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <History className="w-4 h-4" aria-hidden="true" />
                    <span>السجل</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Modals */}
      <AddCustomerModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        profile={profile}
        defaultCreditLimit={creditSettings.defaultCreditLimit}
      />

      <TransactionModal
        key={`${txModalState.customer?.id || 'none'}-${txModalState.type}-${txModalState.open}`}
        open={txModalState.open}
        onClose={() => setTxModalState((prev) => ({ ...prev, open: false }))}
        customer={txModalState.customer}
        initialType={txModalState.type}
        profile={profile}
        strictLimit={creditSettings.strictLimit}
      />

      <CustomerTransactionsSheet
        open={Boolean(historyCustomer)}
        onClose={() => setHistoryCustomer(null)}
        customer={historyCustomer}
        transactions={txQuery.items}
        profile={profile}
      />
    </div>
  );
}
