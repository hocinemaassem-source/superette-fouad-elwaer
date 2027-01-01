import { useMemo, useState } from 'react';
import { Receipt, PlusCircle, X } from 'lucide-react';
import { APP_CONFIG, COLLECTIONS, ROLES } from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { CardSkeleton, StatSkeleton } from '../../components/ui/LoadingSkeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { MoneyAmount, OperationDateTime } from '../../components/ui/LtrValue';
import { SearchDateFilterBar } from '../../components/ui/SearchDateFilterBar';
import { StaffAttributionBadge } from '../../components/ui/StaffAttributionBadge';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { OwnerRecordActions } from '../../components/ui/OwnerRecordActions';
import { getRecordAuthorName, matchesDateRange } from '../../utils/listFilters';
import { createExpense, deleteExpense, updateExpense } from './operationsService';
import { EXPENSE_CATEGORIES, sumTodaysExpenses } from './operationsUtils';

export function ExpensesPage({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const { isSubmitting: isMutatingOwner, runWithLock: runOwnerLock } = useSubmitLock();

  const expensesQuery = useFirestoreCollection(COLLECTIONS.EXPENSES, {
    maxItems: 100,
    orderField: 'createdAt',
  });

  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all');

  // Owner-only edit & delete state
  const [editingExpense, setEditingExpense] = useState(null);
  const [editCategory, setEditCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [editAmount, setEditAmount] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState('');
  const [deletingExpense, setDeletingExpense] = useState(null);

  const todaysTotal = useMemo(
    () => sumTodaysExpenses(expensesQuery.items),
    [expensesQuery.items]
  );

  const filteredExpenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return expensesQuery.items.filter((exp) => {
      if (!matchesDateRange(exp.createdAt, dateFilter)) return false;
      if (!q) return true;
      const catText = String(exp.category || exp.title || '').toLowerCase();
      const noteText = String(exp.note || '').toLowerCase();
      const authorText = isOwner ? getRecordAuthorName(exp).toLowerCase() : '';
      return catText.includes(q) || noteText.includes(q) || authorText.includes(q);
    });
  }, [expensesQuery.items, searchTerm, dateFilter, isOwner]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setFormError('');
      try {
        await createExpense({
          category,
          amount,
          note,
          profile,
          storeName,
        });
        await triggerLightHaptic();
        setAmount('');
        setNote('');
        showToast({ message: `تم تسجيل مصروف (${category}) بنجاح.`, type: 'success' });
      } catch (err) {
        const msg = err.message || 'تعذّر تسجيل المصروف.';
        setFormError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleOpenEditExpense = (exp) => {
    if (!isOwner) return;
    setEditingExpense(exp);
    const cat = exp.category || exp.title || EXPENSE_CATEGORIES[0];
    setEditCategory(EXPENSE_CATEGORIES.includes(cat) ? cat : 'متفرقات');
    setEditAmount(String(exp.amount ?? ''));
    setEditNote(exp.note || '');
    setEditError('');
  };

  const handleSaveEditExpense = async (e) => {
    e.preventDefault();
    if (!editingExpense?.id || !isOwner) return;
    await runOwnerLock(async () => {
      setEditError('');
      try {
        await updateExpense({
          expenseId: editingExpense.id,
          category: editCategory,
          amount: editAmount,
          note: editNote,
          profile,
        });
        await triggerLightHaptic();
        showToast({ message: 'تم تعديل المصروف بنجاح.', type: 'success' });
        setEditingExpense(null);
      } catch (err) {
        const msg = err.message || 'تعذّر تعديل المصروف.';
        setEditError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleConfirmDeleteExpense = async () => {
    if (!deletingExpense?.id || !isOwner) return;
    await runOwnerLock(async () => {
      try {
        await deleteExpense({ expenseId: deletingExpense.id, profile });
        await triggerLightHaptic();
        showToast({ message: 'تم حذف المصروف بنجاح.', type: 'success' });
        setDeletingExpense(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف المصروف.', type: 'error' });
      }
    });
  };

  const isLoading = expensesQuery.loading && expensesQuery.items.length === 0;

  return (
    <div className="space-y-4">
      {isLoading ? (
        <StatSkeleton count={2} />
      ) : (
        <section
          aria-label="ملخص مصاريف اليوم"
          className="rounded-2xl bg-amber-600 text-white p-4 shadow-sm flex items-center justify-between gap-3"
        >
          <div>
            <p className="text-xs font-bold text-amber-100">إجمالي مصاريف اليوم</p>
            <div className="mt-1">
              <MoneyAmount amount={todaysTotal} className="text-2xl text-white" />
            </div>
          </div>
          <Receipt className="w-9 h-9 text-amber-200 shrink-0" aria-hidden="true" />
        </section>
      )}

      {/* Quick Add Expense Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
        noValidate
      >
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
          <PlusCircle className="w-5 h-5 text-emerald-600" aria-hidden="true" />
          <span>تسجيل مصروف يومي سريع</span>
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
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">الفئة</p>
          <div className="flex flex-wrap gap-2">
            {EXPENSE_CATEGORIES.map((cat) => {
              const selected = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[48px] px-4 rounded-xl text-xs font-bold border transition ${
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
            htmlFor="expense-amount-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            المبلغ ({APP_CONFIG.CURRENCY}) *
          </label>
          <input
            id="expense-amount-input"
            type="number"
            inputMode="decimal"
            dir="ltr"
            min="1"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="expense-note-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            تفاصيل (اختياري)
          </label>
          <input
            id="expense-note-input"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="مثال: خبز الصباح / مصروف نقل"
            maxLength={300}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
        >
          {isSubmitting ? 'جاري الحفظ...' : 'حفظ المصروف'}
        </button>
      </form>

      {/* Smart Search & Quick Date Filter Pills */}
      <SearchDateFilterBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          isOwner
            ? 'بحث في المصاريف (الفئة، الملاحظة أو العامل)...'
            : 'بحث في المصاريف (الفئة أو الملاحظة)...'
        }
        searchLabel="بحث في قائمة المصاريف"
        dateFilter={dateFilter}
        onDateFilterChange={setDateFilter}
      />

      {/* Expenses History */}
      {isLoading ? (
        <CardSkeleton count={3} />
      ) : expensesQuery.error ? (
        <ErrorBanner message={expensesQuery.error} onRetry={expensesQuery.retry} />
      ) : filteredExpenses.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={
            expensesQuery.items.length === 0
              ? 'لا توجد مصاريف مسجلة'
              : 'لا توجد مصاريف مطابقة للبحث'
          }
          description={
            expensesQuery.items.length === 0
              ? 'سجّل مصاريف اليوم لتُحسب تلقائياً في تقرير إغلاق الصندوق.'
              : 'جرّب تغيير كلمة البحث أو الفترة الزمنية المختارة.'
          }
          actionLabel={expensesQuery.items.length === 0 ? '' : 'إعادة ضبط التصفية'}
          onAction={
            expensesQuery.items.length === 0
              ? null
              : () => {
                  setSearchTerm('');
                  setDateFilter('all');
                }
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {filteredExpenses.map((exp) => (
            <li
              key={exp.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {exp.category || exp.title || 'مصروف'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {exp.note || 'مسجّل'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <StaffAttributionBadge record={exp} isOwner={isOwner} />
                    <OperationDateTime
                      value={exp.createdAt}
                      className="text-[11px] text-slate-400 dark:text-slate-500"
                    />
                  </div>
                </div>
                <MoneyAmount amount={exp.amount} className="text-sm text-amber-700 dark:text-amber-400 shrink-0" />
              </div>

              {isOwner && (
                <OwnerRecordActions
                  isOwner={isOwner}
                  itemLabel={`مصروف ${exp.category || exp.title || ''}`}
                  onEdit={() => handleOpenEditExpense(exp)}
                  onDelete={() => setDeletingExpense(exp)}
                  className="pt-2 border-t border-slate-100 dark:border-slate-800 justify-end"
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Owner-Only Edit Expense Modal */}
      {isOwner && editingExpense && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-expense-title"
        >
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="edit-expense-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-50"
              >
                تعديل المصروف
              </h3>
              <button
                type="button"
                disabled={isMutatingOwner}
                onClick={() => setEditingExpense(null)}
                aria-label="إغلاق نافذة التعديل"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
              >
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEditExpense} className="space-y-3" noValidate>
              <div>
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">الفئة</p>
                <div className="flex flex-wrap gap-2">
                  {EXPENSE_CATEGORIES.map((cat) => {
                    const selected = editCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setEditCategory(cat)}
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
                  htmlFor="edit-expense-amount"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  المبلغ ({APP_CONFIG.CURRENCY}) *
                </label>
                <input
                  id="edit-expense-amount"
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min="1"
                  step="any"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-expense-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  تفاصيل
                </label>
                <input
                  id="edit-expense-note"
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  maxLength={300}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={isMutatingOwner}
                  onClick={() => setEditingExpense(null)}
                  className="min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isMutatingOwner}
                  className="min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-sm"
                >
                  {isMutatingOwner ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Owner-Only Delete Expense Confirm Modal */}
      <ConfirmModal
        open={Boolean(deletingExpense)}
        title="تأكيد حذف المصروف"
        message={`هل أنت متأكد من حذف مصروف «${deletingExpense?.category || deletingExpense?.title || ''}» بقيمة ${deletingExpense?.amount ?? 0} ${APP_CONFIG.CURRENCY}؟`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isMutatingOwner}
        onConfirm={handleConfirmDeleteExpense}
        onCancel={() => setDeletingExpense(null)}
      />
    </div>
  );
}
