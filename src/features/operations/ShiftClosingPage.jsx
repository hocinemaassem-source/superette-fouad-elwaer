import { useMemo, useState } from 'react';
import { Calculator, Lock, X } from 'lucide-react';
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
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { OwnerRecordActions } from '../../components/ui/OwnerRecordActions';
import { sumTodaysPayments } from '../credits/creditUtils';
import {
  createShiftClosing,
  deleteShiftClosing,
  updateShiftClosing,
} from './operationsService';
import {
  computeShiftNetSummary,
  sumTodaysExpenses,
  sumTodaysSupplierPaid,
} from './operationsUtils';

export function ShiftClosingPage({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;
  const isStaff = profile?.role === ROLES.STAFF;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();
  const { isSubmitting: isMutatingOwner, runWithLock: runOwnerLock } = useSubmitLock();

  const txQuery = useFirestoreCollection(COLLECTIONS.CREDIT_TRANSACTIONS, {
    maxItems: 150,
    orderField: 'createdAt',
  });
  const invoicesQuery = useFirestoreCollection(COLLECTIONS.SUPPLIER_INVOICES, {
    maxItems: 100,
    orderField: 'createdAt',
  });
  const expensesQuery = useFirestoreCollection(COLLECTIONS.EXPENSES, {
    maxItems: 100,
    orderField: 'createdAt',
  });
  const closingsQuery = useFirestoreCollection(COLLECTIONS.SHIFT_CLOSINGS, {
    maxItems: 30,
    orderField: 'createdAt',
  });

  const [cashInDrawer, setCashInDrawer] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Owner-only edit & delete state
  const [editingShift, setEditingShift] = useState(null);
  const [editCash, setEditCash] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState('');
  const [deletingShift, setDeletingShift] = useState(null);

  const todaysCreditPayments = useMemo(
    () => sumTodaysPayments(txQuery.items),
    [txQuery.items]
  );
  const todaysSupplierPaid = useMemo(
    () => sumTodaysSupplierPaid(invoicesQuery.items),
    [invoicesQuery.items]
  );
  const todaysExpenses = useMemo(
    () => sumTodaysExpenses(expensesQuery.items),
    [expensesQuery.items]
  );

  const liveSummary = useMemo(
    () =>
      computeShiftNetSummary({
        cashInDrawer: cashInDrawer === '' ? 0 : cashInDrawer,
        todaysCreditPayments,
        todaysSupplierPaid,
        todaysExpenses,
      }),
    [cashInDrawer, todaysCreditPayments, todaysSupplierPaid, todaysExpenses]
  );

  // Staff privacy lock: staff only see their own shift closings; owner sees all staff closings
  const visibleClosings = useMemo(() => {
    if (!isStaff) return closingsQuery.items;
    return closingsQuery.items.filter((row) => row.createdBy === profile?.uid);
  }, [closingsQuery.items, isStaff, profile?.uid]);

  const handleSubmit = (e) => {
    e.preventDefault();
    setFormError('');
    if (cashInDrawer === '' || Number(cashInDrawer) < 0) {
      setFormError('يرجى إدخال المبلغ النقدي الموجود في الصندوق.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmCloseShift = async () => {
    await runWithLock(async () => {
      setFormError('');
      try {
        await createShiftClosing({
          cashInDrawer,
          todaysCreditPayments,
          todaysSupplierPaid,
          todaysExpenses,
          note,
          profile,
          storeName,
        });
        await triggerLightHaptic();
        setCashInDrawer('');
        setNote('');
        setConfirmOpen(false);
        showToast({
          message: 'تم إغلاق المناوبة وإرسال التقرير للمالك.',
          type: 'success',
        });
      } catch (err) {
        const msg = err.message || 'تعذّر تسجيل إغلاق المناوبة.';
        setFormError(msg);
        setConfirmOpen(false);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleOpenEditShift = (row) => {
    if (!isOwner) return;
    const cash =
      typeof row.cashInDrawer === 'number'
        ? row.cashInDrawer
        : Number(row.cashCounted) || 0;
    setEditingShift(row);
    setEditCash(String(cash));
    setEditNote(row.note || '');
    setEditError('');
  };

  const handleSaveEditShift = async (e) => {
    e.preventDefault();
    if (!editingShift?.id || !isOwner) return;
    await runOwnerLock(async () => {
      setEditError('');
      try {
        await updateShiftClosing({
          shiftId: editingShift.id,
          cashInDrawer: editCash,
          note: editNote,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: 'تم تعديل سجل إغلاق المناوبة وإعادة حساب الصافي بنجاح.',
          type: 'success',
        });
        setEditingShift(null);
      } catch (err) {
        const msg = err.message || 'تعذّر تعديل سجل الصندوق.';
        setEditError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleConfirmDeleteShift = async () => {
    if (!deletingShift?.id || !isOwner) return;
    await runOwnerLock(async () => {
      try {
        await deleteShiftClosing({ shiftId: deletingShift.id, profile });
        await triggerLightHaptic();
        showToast({ message: 'تم حذف سجل إغلاق المناوبة بنجاح.', type: 'success' });
        setDeletingShift(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف سجل الصندوق.', type: 'error' });
      }
    });
  };

  const isLoading =
    closingsQuery.loading &&
    closingsQuery.items.length === 0 &&
    txQuery.loading;

  return (
    <div className="space-y-4">
      {/* Live Daily Auto-Summary */}
      {isLoading ? (
        <StatSkeleton count={4} />
      ) : (
        <section aria-label="ملخص الكيسة اليومي التلقائي" className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              تسديدات الكريدي اليوم
            </p>
            <MoneyAmount
              amount={todaysCreditPayments}
              className="text-base text-emerald-600 dark:text-emerald-400 mt-1"
            />
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              المدفوع للموردين اليوم
            </p>
            <MoneyAmount
              amount={todaysSupplierPaid}
              className="text-base text-amber-600 dark:text-amber-400 mt-1"
            />
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              مصاريف اليوم
            </p>
            <MoneyAmount
              amount={todaysExpenses}
              className="text-base text-amber-600 dark:text-amber-400 mt-1"
            />
          </div>

          <div className="rounded-2xl bg-emerald-600 text-white p-3.5">
            <p className="text-[11px] font-bold text-emerald-100">
              حركة الكريدي والمصاريف اليوم
            </p>
            <MoneyAmount amount={liveSummary.netShiftBalance} className="text-base text-white mt-1" />
          </div>
        </section>
      )}

      {/* Submit Shift Closing Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
        noValidate
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">
            إغلاق الكيسة (نهاية المناوبة)
          </h2>
          <Lock className="w-4 h-4 text-amber-600" aria-hidden="true" />
        </div>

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
            htmlFor="cash-in-drawer-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            النقد المعدود في الدرج ({APP_CONFIG.CURRENCY}) *
          </label>
          <input
            id="cash-in-drawer-input"
            type="number"
            inputMode="decimal"
            dir="ltr"
            min="0"
            step="any"
            value={cashInDrawer}
            onChange={(e) => setCashInDrawer(e.target.value)}
            placeholder="0"
            className="w-full min-h-[52px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left text-lg font-extrabold focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="shift-closing-note"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
          >
            ملاحظات المناوبة (اختياري)
          </label>
          <input
            id="shift-closing-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="أي ملاحظات حول الفكة أو الصندوق"
            maxLength={300}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
        >
          {isSubmitting ? 'جاري الحفظ...' : 'تأكيد إغلاق المناوبة'}
        </button>
      </form>

      {/* Previous Shift Closings (Privacy-filtered for staff) */}
      <section className="space-y-2.5">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">
          {isStaff ? 'سجل إغلاقات الكيسة الخاصة بك' : 'سجل إغلاقات الكيسة السابقة'}
        </h3>

        {closingsQuery.loading && closingsQuery.items.length === 0 ? (
          <CardSkeleton count={2} />
        ) : closingsQuery.error ? (
          <ErrorBanner message={closingsQuery.error} onRetry={closingsQuery.retry} />
        ) : visibleClosings.length === 0 ? (
          <EmptyState
            icon={Calculator}
            title="لا توجد إغلاقات مسجلة"
            description="بعد إغلاق أول مناوبة سيظهر ملخص الصندوق وحركة اليوم هنا."
          />
        ) : (
          <ul className="space-y-2.5">
            {visibleClosings.map((row) => {
              const cash =
                typeof row.cashInDrawer === 'number'
                  ? row.cashInDrawer
                  : Number(row.cashCounted) || 0;
              return (
                <li
                  key={row.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                        {row.createdByName || 'إغلاق مناوبة'}
                      </p>
                      <OperationDateTime
                        value={row.createdAt}
                        className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5"
                      />
                    </div>
                    <MoneyAmount
                      amount={cash}
                      className="text-sm text-emerald-700 dark:text-emerald-400 shrink-0"
                    />
                  </div>
                  {typeof row.netShiftBalance === 'number' && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      حركة الكريدي والمصاريف: <MoneyAmount amount={row.netShiftBalance} /> • تسديدات:{' '}
                      <MoneyAmount amount={row.todaysCreditPayments || 0} /> • مصاريف:{' '}
                      <MoneyAmount amount={row.todaysExpenses || 0} />
                    </p>
                  )}
                  {row.note && (
                    <p className="text-xs text-slate-400 dark:text-slate-500">{row.note}</p>
                  )}

                  {isOwner && (
                    <OwnerRecordActions
                      isOwner={isOwner}
                      itemLabel="إغلاق المناوبة"
                      onEdit={() => handleOpenEditShift(row)}
                      onDelete={() => setDeletingShift(row)}
                      className="pt-2 mt-1 border-t border-slate-100 dark:border-slate-800 justify-end"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmModal
        open={confirmOpen}
        title="تأكيد إغلاق المناوبة"
        message={`هل أنت متأكد من إغلاق المناوبة بمبلغ ${cashInDrawer || 0} ${APP_CONFIG.CURRENCY} في الدرج؟ ${
          isOwner
            ? 'يمكنك تعديل أو حذف السجل لاحقاً بصلاحية المالك.'
            : 'لا يمكن تعديل التقرير أو حذفه بعد الحفظ.'
        }`}
        confirmLabel="تأكيد"
        cancelLabel="إلغاء"
        variant="warning"
        isSubmitting={isSubmitting}
        onConfirm={handleConfirmCloseShift}
        onCancel={() => setConfirmOpen(false)}
      />

      {/* Owner-Only Edit Shift Closing Modal */}
      {isOwner && editingShift && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-shift-title"
        >
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="edit-shift-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-50"
              >
                تعديل إغلاق المناوبة
              </h3>
              <button
                type="button"
                disabled={isMutatingOwner}
                onClick={() => setEditingShift(null)}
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

            <form onSubmit={handleSaveEditShift} className="space-y-3" noValidate>
              <div>
                <label
                  htmlFor="edit-shift-cash"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  النقد المعدود في الدرج ({APP_CONFIG.CURRENCY}) *
                </label>
                <input
                  id="edit-shift-cash"
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min="0"
                  step="any"
                  value={editCash}
                  onChange={(e) => setEditCash(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-shift-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  ملاحظات المناوبة
                </label>
                <input
                  id="edit-shift-note"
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
                  onClick={() => setEditingShift(null)}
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

      {/* Owner-Only Delete Shift Closing Confirm Modal */}
      <ConfirmModal
        open={Boolean(deletingShift)}
        title="تأكيد حذف إغلاق المناوبة"
        message={`هل أنت متأكد من حذف سجل إغلاق المناوبة (${deletingShift?.createdByName || 'إغلاق مناوبة'})؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isMutatingOwner}
        onConfirm={handleConfirmDeleteShift}
        onCancel={() => setDeletingShift(null)}
      />
    </div>
  );
}
