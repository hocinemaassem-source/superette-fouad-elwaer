import { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  MessageCircle,
  History,
  Wallet,
  Banknote,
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
import { CardSkeleton, StatSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { MoneyAmount, PhoneNumber } from '../../components/ui/LtrValue';
import { SearchDateFilterBar } from '../../components/ui/SearchDateFilterBar';
import { StaffAttributionBadge } from '../../components/ui/StaffAttributionBadge';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { OwnerRecordActions } from '../../components/ui/OwnerRecordActions';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { getRecordAuthorName, matchesDateRange } from '../../utils/listFilters';
import { syncOwnerDueDateReminders } from '../../services/localNotifications';
import { deleteCustomer } from './creditService';
import {
  buildWhatsAppReminderUrl,
  getCreditLimitStatus,
  isDueTodayOrOverdue,
  normalizeAlgerianPhone,
  sumTodaysPayments,
  sumTotalCredits,
  toDateSafe,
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
  const { isSubmitting: isDeletingCustomer, runWithLock: runDeleteLock } = useSubmitLock();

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

  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [deletingCustomer, setDeletingCustomer] = useState(null);
  const [txModalState, setTxModalState] = useState({
    open: false,
    customer: null,
    type: CREDIT_TX_TYPES.DEBT,
  });
  const [historyCustomer, setHistoryCustomer] = useState(null);

  const liveHistoryCustomer = useMemo(() => {
    if (!historyCustomer) return null;
    return customersQuery.items.find((c) => c.id === historyCustomer.id) || historyCustomer;
  }, [customersQuery.items, historyCustomer]);

  const handleConfirmDeleteCustomer = async () => {
    if (!deletingCustomer?.id || !isOwner) return;
    await runDeleteLock(async () => {
      try {
        await deleteCustomer({
          customerId: deletingCustomer.id,
          customerName: deletingCustomer.fullName || deletingCustomer.customerName || '',
          profile,
        });
        await triggerLightHaptic();
        if (historyCustomer?.id === deletingCustomer.id) {
          setHistoryCustomer(null);
        }
        showToast({
          message: `تم حذف حساب الزبون «${deletingCustomer.fullName || deletingCustomer.customerName || 'الزبون'}» وتحديث الإجماليات.`,
          type: 'success',
        });
        setDeletingCustomer(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف حساب الزبون.', type: 'error' });
      }
    });
  };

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

  const latestTxByCustomer = useMemo(() => {
    const map = new Map();
    for (const tx of txQuery.items) {
      if (!tx.customerId) continue;
      const existing = map.get(tx.customerId);
      const txTime = toDateSafe(tx.createdAt)?.getTime() || 0;
      const existingTime = existing ? toDateSafe(existing.createdAt)?.getTime() || 0 : -1;
      if (!existing || txTime > existingTime) {
        map.set(tx.customerId, tx);
      }
    }
    return map;
  }, [txQuery.items]);

  const customerIdsWithTxInRange = useMemo(() => {
    if (dateFilter === 'all') return null;
    const ids = new Set();
    for (const tx of txQuery.items) {
      if (tx.customerId && matchesDateRange(tx.createdAt, dateFilter)) {
        ids.add(tx.customerId);
      }
    }
    return ids;
  }, [txQuery.items, dateFilter]);

  const filteredCustomers = useMemo(() => {
    const queryText = searchTerm.trim().toLowerCase();
    const queryPhone = normalizeAlgerianPhone(searchTerm);

    return customersQuery.items.filter((customer) => {
      const name = String(customer.fullName || customer.customerName || '').toLowerCase();
      const phone = normalizeAlgerianPhone(customer.phone || '');
      const latestTx = latestTxByCustomer.get(customer.id);
      const authorText = isOwner
        ? `${getRecordAuthorName(customer)} ${getRecordAuthorName(latestTx)}`.toLowerCase()
        : '';

      const matchesSearch =
        !queryText ||
        name.includes(queryText) ||
        (queryPhone && phone.includes(queryPhone)) ||
        (authorText && authorText.includes(queryText));

      if (!matchesSearch) return false;

      if (dateFilter !== 'all') {
        const hasTxInRange = customerIdsWithTxInRange?.has(customer.id);
        const customerInRange = matchesDateRange(
          customer.updatedAt || customer.createdAt,
          dateFilter
        );
        if (!hasTxInRange && !customerInRange) return false;
      }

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
  }, [
    customersQuery.items,
    searchTerm,
    activeFilter,
    dateFilter,
    customerIdsWithTxInRange,
    latestTxByCustomer,
    isOwner,
  ]);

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

      {/* Search, Add Customer & Quick Date Filter Pills */}
      <SearchDateFilterBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          isOwner
            ? 'بحث باسم الزبون، الهاتف أو العامل...'
            : 'بحث باسم الزبون أو رقم الهاتف...'
        }
        searchLabel="بحث في دفتر الكريدي"
        dateFilter={dateFilter}
        onDateFilterChange={setDateFilter}
        trailingAction={
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shrink-0 transition"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>زبون جديد</span>
          </button>
        }
      />

      {/* Quick Status Filter Chips */}
      <div
        role="group"
        aria-label="تصفية حسب الحالة"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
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
          actionLabel={
            customersQuery.items.length === 0 ? 'إضافة أول زبون' : 'إعادة ضبط التصفية'
          }
          onAction={
            customersQuery.items.length === 0
              ? () => setAddModalOpen(true)
              : () => {
                  setSearchTerm('');
                  setActiveFilter('all');
                  setDateFilter('all');
                }
          }
        />
      ) : (
        <ul className="space-y-3">
          {filteredCustomers.map((customer) => {
            const balance = Number(customer.currentBalance) || 0;
            const limit = Number(customer.creditLimit) || APP_CONFIG.DEFAULT_CREDIT_LIMIT;
            const limitStatus = getCreditLimitStatus(balance, limit);
            const dueFlag = isDueTodayOrOverdue(customer.nextDueDate, balance);
            const latestTx = latestTxByCustomer.get(customer.id);
            const attributionRecord = getRecordAuthorName(latestTx) ? latestTx : customer;
            const customerTxs = txQuery.items.filter((tx) => tx.customerId === customer.id);
            const waUrl = buildWhatsAppReminderUrl({
              phone: customer.phone,
              fullName: customer.fullName || customer.customerName,
              currentBalance: balance,
              nextDueDate: customer.nextDueDate,
              storeName,
              transactions: customerTxs,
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

                    <StaffAttributionBadge
                      record={attributionRecord}
                      isOwner={isOwner}
                      className="mt-1.5"
                    />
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

                {isOwner && (
                  <OwnerRecordActions
                    isOwner={isOwner}
                    itemLabel={`الزبون ${customer.fullName || customer.customerName || ''}`}
                    onEdit={() => {
                      setEditingCustomer(customer);
                      setAddModalOpen(true);
                    }}
                    onDelete={() => setDeletingCustomer(customer)}
                    className="pt-2 border-t border-slate-100 dark:border-slate-800 justify-end"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Modals */}
      <AddCustomerModal
        open={addModalOpen}
        onClose={() => {
          setAddModalOpen(false);
          setEditingCustomer(null);
        }}
        profile={profile}
        defaultCreditLimit={creditSettings.defaultCreditLimit}
        customerToEdit={editingCustomer}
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
        open={Boolean(liveHistoryCustomer)}
        onClose={() => setHistoryCustomer(null)}
        customer={liveHistoryCustomer}
        transactions={txQuery.items}
        profile={profile}
      />

      <ConfirmModal
        open={Boolean(deletingCustomer)}
        title="تأكيد حذف حساب الزبون"
        message={`هل أنت متأكد من حذف الزبون «${deletingCustomer?.fullName || deletingCustomer?.customerName || ''}» وجميع عمليات الكريدي والتسديد المرتبطة به؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isDeletingCustomer}
        onConfirm={handleConfirmDeleteCustomer}
        onCancel={() => setDeletingCustomer(null)}
      />
    </div>
  );
}
