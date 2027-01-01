import { useMemo, useRef, useState } from 'react';
import { Truck, Camera, Image as ImageIcon, PlusCircle, X, Trash2 } from 'lucide-react';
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
import {
  captureNativeReceiptPhoto,
  compressFileToReceipt,
  estimateDataUrlBytes,
  isNativeCameraAvailable,
} from '../../services/imageCompressor';
import {
  createSupplierInvoice,
  deleteSupplierInvoice,
  deleteSupplierInvoicesByName,
  fetchReceiptImage,
  updateSupplierInvoice,
} from './operationsService';
import {
  computeRemainingDebt,
  sumRemainingSupplierDebt,
  sumTodaysIncomingGoods,
} from './operationsUtils';

export function SuppliersPage({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const isOwner = profile?.role === ROLES.OWNER;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();

  const invoicesQuery = useFirestoreCollection(COLLECTIONS.SUPPLIER_INVOICES, {
    maxItems: 100,
    orderField: 'createdAt',
  });

  const fileInputRef = useRef(null);
  const [showForm, setShowForm] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('credit'); // 'paid' | 'credit'
  const [paidAmount, setPaidAmount] = useState('');
  const [note, setNote] = useState('');
  const [receiptBase64, setReceiptBase64] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [formError, setFormError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all');

  const [viewingReceipt, setViewingReceipt] = useState({
    open: false,
    loading: false,
    src: '',
    title: '',
  });

  // Owner-only edit & delete state
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [editSupplierName, setEditSupplierName] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editPaidAmount, setEditPaidAmount] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState('');
  const [deletingInvoice, setDeletingInvoice] = useState(null);
  const [deletingSupplierName, setDeletingSupplierName] = useState('');
  const { isSubmitting: isMutatingOwner, runWithLock: runOwnerLock } = useSubmitLock();

  const handleOpenEditInvoice = (inv) => {
    if (!isOwner) return;
    const total =
      typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0;
    const paid =
      typeof inv.paidAmount === 'number'
        ? inv.paidAmount
        : inv.paid
          ? total
          : 0;
    setEditingInvoice(inv);
    setEditSupplierName(inv.supplierName || '');
    setEditTotalAmount(String(total));
    setEditPaidAmount(String(paid));
    setEditNote(inv.note || '');
    setEditError('');
  };

  const handleSaveEditInvoice = async (e) => {
    e.preventDefault();
    if (!editingInvoice?.id || !isOwner) return;
    await runOwnerLock(async () => {
      setEditError('');
      try {
        await updateSupplierInvoice({
          invoiceId: editingInvoice.id,
          supplierName: editSupplierName,
          totalAmount: editTotalAmount,
          paidAmount: editPaidAmount === '' ? 0 : editPaidAmount,
          note: editNote,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: 'تم تعديل فاتورة المورد وإعادة حساب الدين المتبقي بنجاح.',
          type: 'success',
        });
        setEditingInvoice(null);
      } catch (err) {
        const msg = err.message || 'تعذّر تعديل الفاتورة.';
        setEditError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!deletingInvoice?.id || !isOwner) return;
    await runOwnerLock(async () => {
      try {
        await deleteSupplierInvoice({ invoiceId: deletingInvoice.id, profile });
        await triggerLightHaptic();
        showToast({
          message: 'تم حذف فاتورة المورد وتحديث إجمالي ديون الموردين.',
          type: 'success',
        });
        setDeletingInvoice(null);
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف الفاتورة.', type: 'error' });
      }
    });
  };

  const handleConfirmDeleteAllSupplierInvoices = async () => {
    if (!deletingSupplierName || !isOwner) return;
    await runOwnerLock(async () => {
      try {
        const res = await deleteSupplierInvoicesByName({
          supplierName: deletingSupplierName,
          profile,
        });
        await triggerLightHaptic();
        showToast({
          message: `تم حذف المورد «${deletingSupplierName}» (${res.deletedInvoicesCount} فاتورة) وتحديث الإجماليات.`,
          type: 'success',
        });
        setDeletingSupplierName('');
      } catch (err) {
        showToast({ message: err.message || 'تعذّر حذف فواتير المورد.', type: 'error' });
      }
    });
  };

  const editPreviewRemaining = computeRemainingDebt(
    editTotalAmount,
    editPaidAmount === '' ? 0 : editPaidAmount
  );

  const invoiceCountBySupplier = useMemo(() => {
    const counts = new Map();
    for (const inv of invoicesQuery.items) {
      const key = String(inv.supplierName || '').trim();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [invoicesQuery.items]);

  const todaysIncoming = useMemo(
    () => sumTodaysIncomingGoods(invoicesQuery.items),
    [invoicesQuery.items]
  );

  const totalRemainingDebt = useMemo(
    () => sumRemainingSupplierDebt(invoicesQuery.items),
    [invoicesQuery.items]
  );

  const filteredInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return invoicesQuery.items.filter((inv) => {
      if (!matchesDateRange(inv.createdAt, dateFilter)) return false;
      if (!q) return true;
      const supplierText = String(inv.supplierName || '').toLowerCase();
      const noteText = String(inv.note || '').toLowerCase();
      const authorText = isOwner ? getRecordAuthorName(inv).toLowerCase() : '';
      return supplierText.includes(q) || noteText.includes(q) || authorText.includes(q);
    });
  }, [invoicesQuery.items, searchTerm, dateFilter, isOwner]);

  const effectivePaidAmount =
    paymentStatus === 'paid' ? Number(totalAmount) || 0 : paidAmount === '' ? 0 : Number(paidAmount) || 0;
  const previewRemaining = computeRemainingDebt(totalAmount, effectivePaidAmount);

  const handleCaptureClick = async () => {
    setFormError('');
    if (isNativeCameraAvailable()) {
      setCompressing(true);
      try {
        const compressed = await captureNativeReceiptPhoto();
        if (compressed) {
          setReceiptBase64(compressed);
          showToast({ message: 'تم التقاط وضغط صورة البون بنجاح.', type: 'info' });
        }
      } catch (err) {
        setFormError(err.message || 'تعذّر التقاط صورة البون.');
      } finally {
        setCompressing(false);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setCompressing(true);
    try {
      const compressed = await compressFileToReceipt(file);
      setReceiptBase64(compressed);
      showToast({ message: 'تم ضغط صورة البون (<120 كيلوبايت) بنجاح.', type: 'info' });
    } catch (err) {
      setFormError(err.message || 'تعذّر ضغط الصورة.');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setFormError('');
      try {
        await createSupplierInvoice({
          supplierName,
          totalAmount,
          paidAmount: effectivePaidAmount,
          note,
          receiptBase64,
          profile,
          storeName,
        });
        await triggerLightHaptic();
        showToast({ message: 'تم تسجيل فاتورة المورد بنجاح.', type: 'success' });
        setSupplierName('');
        setTotalAmount('');
        setPaymentStatus('credit');
        setPaidAmount('');
        setNote('');
        setReceiptBase64('');
        setShowForm(false);
      } catch (err) {
        const msg = err.message || 'تعذّر حفظ فاتورة المورد.';
        setFormError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const handleOpenReceipt = async (invoice) => {
    setViewingReceipt({
      open: true,
      loading: true,
      src: '',
      title: invoice.supplierName || 'صورة البون',
    });
    try {
      const src = await fetchReceiptImage(invoice.id);
      setViewingReceipt((prev) => ({ ...prev, loading: false, src }));
    } catch {
      setViewingReceipt({ open: false, loading: false, src: '', title: '' });
      showToast({ message: 'تعذّر تحميل صورة البون.', type: 'error' });
    }
  };

  const isLoading = invoicesQuery.loading && invoicesQuery.items.length === 0;

  return (
    <div className="space-y-4">
      {/* Top Summary */}
      {isLoading ? (
        <StatSkeleton count={2} />
      ) : (
        <section aria-label="ملخص الموردين" className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-emerald-600 text-white p-3.5 shadow-sm">
            <p className="text-[11px] font-bold text-emerald-100">إجمالي السلعة الداخلة اليوم</p>
            <div className="mt-1.5">
              <MoneyAmount amount={todaysIncoming} className="text-lg text-white" />
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              إجمالي ديون الموردين المتبقية
            </p>
            <div className="mt-1.5">
              <MoneyAmount
                amount={totalRemainingDebt}
                className="text-lg text-amber-600 dark:text-amber-400"
              />
            </div>
          </div>
        </section>
      )}

      {/* Header + Add Button */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-50">
          فواتير الموردين والسلعة الداخلة
        </h2>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition"
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>{showForm ? 'إخفاء النموذج' : 'فاتورة جديدة'}</span>
        </button>
      </div>

      {/* Add Supplier Invoice Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5"
          noValidate
        >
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
              htmlFor="supplier-name-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              اسم المورد *
            </label>
            <input
              id="supplier-name-input"
              type="text"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="مثال: موزع الحليب والمشروبات"
              maxLength={120}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">حالة الدفع</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentStatus('paid');
                  setPaidAmount('');
                }}
                className={`min-h-[48px] rounded-xl text-xs font-extrabold border transition ${
                  paymentStatus === 'paid'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                مدفوع
              </button>
              <button
                type="button"
                onClick={() => setPaymentStatus('credit')}
                className={`min-h-[48px] rounded-xl text-xs font-extrabold border transition ${
                  paymentStatus === 'credit'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                كريدي
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={paymentStatus === 'paid' ? 'col-span-2' : ''}>
              <label
                htmlFor="supplier-total-input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                المبلغ الإجمالي ({APP_CONFIG.CURRENCY}) *
              </label>
              <input
                id="supplier-total-input"
                type="number"
                inputMode="decimal"
                dir="ltr"
                min="1"
                step="any"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {paymentStatus === 'credit' && (
              <div>
                <label
                  htmlFor="supplier-paid-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  المدفوع نقداً ({APP_CONFIG.CURRENCY})
                </label>
                <input
                  id="supplier-paid-input"
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min="0"
                  step="any"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}
          </div>

          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="font-bold text-amber-900 dark:text-amber-200">
              كريدي المورد المتبقي (تلقائي):
            </span>
            <MoneyAmount
              amount={previewRemaining}
              className="text-sm text-amber-800 dark:text-amber-300"
            />
          </div>

          <div>
            <label
              htmlFor="supplier-note-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              ملاحظات (اختياري)
            </label>
            <input
              id="supplier-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: 20 صندوق عصير + حليب"
              maxLength={300}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Receipt Photo Capture */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={compressing}
                onClick={handleCaptureClick}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>
                  {compressing
                    ? 'جاري ضغط صورة البون...'
                    : receiptBase64
                      ? 'تغيير صورة البون'
                      : 'تصوير / إرفاق صورة البون (اختياري)'}
                </span>
              </button>

              {receiptBase64 && (
                <button
                  type="button"
                  onClick={() => setReceiptBase64('')}
                  aria-label="إزالة صورة البون قبل الحفظ"
                  className="min-w-[48px] min-h-[48px] rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {receiptBase64 && (
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2 flex items-center gap-3">
                <img
                  src={receiptBase64}
                  alt="معاينة صورة البون"
                  className="w-14 h-14 object-cover rounded-lg shrink-0"
                />
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <p className="font-bold">صورة البون جاهزة للرفع</p>
                  <p className="text-[11px] text-slate-400">
                    الحجم بعد الضغط:{' '}
                    <span dir="ltr">
                      {Math.max(1, Math.round(estimateDataUrlBytes(receiptBase64) / 1024))} KB
                    </span>
                  </p>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || compressing}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
          >
            {isSubmitting ? 'جاري الحفظ...' : 'حفظ فاتورة المورد'}
          </button>
        </form>
      )}

      {/* Smart Search & Quick Date Filter Pills */}
      <SearchDateFilterBar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          isOwner
            ? 'بحث باسم المورد، الملاحظة أو العامل...'
            : 'بحث باسم المورد أو الملاحظة...'
        }
        searchLabel="بحث في قائمة الموردين"
        dateFilter={dateFilter}
        onDateFilterChange={setDateFilter}
      />

      {/* Invoice List */}
      {isLoading ? (
        <CardSkeleton count={3} />
      ) : invoicesQuery.error ? (
        <ErrorBanner message={invoicesQuery.error} onRetry={invoicesQuery.retry} />
      ) : filteredInvoices.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={
            invoicesQuery.items.length === 0
              ? 'لا توجد فواتير موردين بعد'
              : 'لا توجد فواتير مطابقة للبحث'
          }
          description={
            invoicesQuery.items.length === 0
              ? 'سجّل أول فاتورة سلعة داخلة مع المبلغ المدفوع وصورة البون.'
              : 'جرّب تغيير اسم المورد أو الفترة الزمنية المختارة.'
          }
          actionLabel={
            invoicesQuery.items.length === 0 ? 'تسجيل أول فاتورة' : 'إعادة ضبط التصفية'
          }
          onAction={
            invoicesQuery.items.length === 0
              ? () => setShowForm(true)
              : () => {
                  setSearchTerm('');
                  setDateFilter('all');
                }
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {filteredInvoices.map((inv) => {
            const total =
              typeof inv.totalAmount === 'number' ? inv.totalAmount : Number(inv.amount) || 0;
            const remaining =
              typeof inv.remainingDebt === 'number'
                ? inv.remainingDebt
                : inv.paid
                  ? 0
                  : total;

            return (
              <li
                key={inv.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {inv.supplierName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {inv.note || 'فاتورة مورد'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      <StaffAttributionBadge record={inv} isOwner={isOwner} />
                      <OperationDateTime
                        value={inv.createdAt}
                        className="text-[11px] text-slate-400 dark:text-slate-500"
                      />
                    </div>
                  </div>

                  <div className="text-end shrink-0">
                    <MoneyAmount amount={total} className="text-sm text-slate-900 dark:text-slate-50" />
                    <p className="text-[11px] font-bold mt-0.5">
                      {remaining > 0 ? (
                        <span className="text-amber-600 dark:text-amber-400">
                          متبقي: <MoneyAmount amount={remaining} />
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">مسدّدة بالكامل</span>
                      )}
                    </p>
                  </div>
                </div>

                {inv.hasReceipt && (
                  <button
                    type="button"
                    onClick={() => handleOpenReceipt(inv)}
                    className="min-h-[48px] w-full rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <ImageIcon className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    <span>عرض صورة البون</span>
                  </button>
                )}

                {isOwner && (() => {
                  const trimmedSupplier = String(inv.supplierName || '').trim();
                  const supplierCount = invoiceCountBySupplier.get(trimmedSupplier) || 0;
                  return (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      {supplierCount >= 2 ? (
                        <button
                          type="button"
                          onClick={() => setDeletingSupplierName(trimmedSupplier)}
                          aria-label={`حذف كل فواتير المورد ${trimmedSupplier}`}
                          className="min-h-[44px] px-3 rounded-xl bg-rose-50/70 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/80 font-bold text-[11px] inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>حذف المورد ({supplierCount})</span>
                        </button>
                      ) : (
                        <span />
                      )}

                      <OwnerRecordActions
                        isOwner={isOwner}
                        itemLabel={`فاتورة ${inv.supplierName || 'المورد'}`}
                        onEdit={() => handleOpenEditInvoice(inv)}
                        onDelete={() => setDeletingInvoice(inv)}
                        className="justify-end"
                      />
                    </div>
                  );
                })()}
              </li>
            );
          })}
        </ul>
      )}

      {/* Owner-Only Edit Supplier Invoice Modal */}
      {isOwner && editingInvoice && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-supplier-invoice-title"
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe max-h-[92vh] overflow-y-auto space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="edit-supplier-invoice-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-50"
              >
                تعديل فاتورة المورد
              </h3>
              <button
                type="button"
                disabled={isMutatingOwner}
                onClick={() => setEditingInvoice(null)}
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

            <form onSubmit={handleSaveEditInvoice} className="space-y-3" noValidate>
              <div>
                <label
                  htmlFor="edit-supplier-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  اسم المورد *
                </label>
                <input
                  id="edit-supplier-name"
                  type="text"
                  value={editSupplierName}
                  onChange={(e) => setEditSupplierName(e.target.value)}
                  maxLength={120}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-supplier-total"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    الإجمالي ({APP_CONFIG.CURRENCY}) *
                  </label>
                  <input
                    id="edit-supplier-total"
                    type="number"
                    inputMode="decimal"
                    dir="ltr"
                    min="1"
                    step="any"
                    value={editTotalAmount}
                    onChange={(e) => setEditTotalAmount(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-supplier-paid"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    المدفوع ({APP_CONFIG.CURRENCY})
                  </label>
                  <input
                    id="edit-supplier-paid"
                    type="number"
                    inputMode="decimal"
                    dir="ltr"
                    min="0"
                    step="any"
                    value={editPaidAmount}
                    onChange={(e) => setEditPaidAmount(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-bold text-amber-900 dark:text-amber-200">
                  المتبقي بعد التعديل:
                </span>
                <MoneyAmount
                  amount={editPreviewRemaining}
                  className="text-sm text-amber-800 dark:text-amber-300"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-supplier-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  ملاحظات
                </label>
                <input
                  id="edit-supplier-note"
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
                  onClick={() => setEditingInvoice(null)}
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

      {/* Owner-Only Delete Supplier Invoice Confirm Modal */}
      <ConfirmModal
        open={Boolean(deletingInvoice)}
        title="تأكيد حذف فاتورة المورد"
        message={`هل أنت متأكد من حذف فاتورة المورد «${deletingInvoice?.supplierName || ''}»؟ سيتم إعادة حساب إجمالي ديون الموردين تلقائياً وحذف صورة البون إن وجدت.`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isMutatingOwner}
        onConfirm={handleConfirmDeleteInvoice}
        onCancel={() => setDeletingInvoice(null)}
      />

      {/* Owner-Only Cascade Delete All Supplier Invoices Confirm Modal */}
      <ConfirmModal
        open={Boolean(deletingSupplierName)}
        title="تأكيد حذف جميع فواتير المورد"
        message={`هل أنت متأكد من حذف المورد «${deletingSupplierName}» وجميع فواتيره (${invoiceCountBySupplier.get(deletingSupplierName) || 0}) وصور البونات المرتبطة بها؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف الكل"
        cancelLabel="إلغاء"
        variant="danger"
        isSubmitting={isMutatingOwner}
        onConfirm={handleConfirmDeleteAllSupplierInvoices}
        onCancel={() => setDeletingSupplierName('')}
      />

      {/* Lazy Receipt Image Modal */}
      {viewingReceipt.open && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                صورة البون — {viewingReceipt.title}
              </h3>
              <button
                type="button"
                onClick={() =>
                  setViewingReceipt({ open: false, loading: false, src: '', title: '' })
                }
                aria-label="إغلاق الصورة"
                className="min-w-[48px] min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {viewingReceipt.loading ? (
              <CardSkeleton count={1} />
            ) : viewingReceipt.src ? (
              <img
                src={viewingReceipt.src}
                alt={`بون ${viewingReceipt.title}`}
                className="w-full max-h-[65vh] object-contain rounded-2xl bg-slate-100 dark:bg-slate-950"
              />
            ) : (
              <p className="text-center text-xs text-slate-500 py-8">
                لم يتم العثور على صورة البون.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
