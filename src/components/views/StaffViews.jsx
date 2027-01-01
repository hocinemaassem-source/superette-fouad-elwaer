import { useMemo, useRef, useState } from 'react';
import {
  PlusCircle,
  Wallet,
  Banknote,
  Truck,
  Receipt,
  AlertCircle,
  Lock,
  Send,
  Search,
  UserPlus,
  Camera,
  Trash2,
  Check,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import {
  APP_CONFIG,
  COLLECTIONS,
  CREDIT_TX_TYPES,
} from '../../config/appConfig';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useFirestoreCollection } from '../../hooks/useFirestoreCollection';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { useToast } from '../ui/ToastContext';
import { CardSkeleton } from '../ui/LoadingSkeleton';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { ConfirmModal } from '../ui/ConfirmModal';
import { MoneyAmount, PhoneNumber } from '../ui/LtrValue';
import { AddCustomerModal } from '../../features/credits/AddCustomerModal';
import { recordCreditTransaction } from '../../features/credits/creditService';
import { normalizeAlgerianPhone } from '../../features/credits/creditUtils';
import {
  createExpense,
  createLowStockItem,
  createSupplierInvoice,
} from '../../features/operations/operationsService';
import {
  EXPENSE_CATEGORIES,
  LOW_STOCK_URGENCIES,
  computeRemainingDebt,
} from '../../features/operations/operationsUtils';
import {
  captureNativeReceiptPhoto,
  compressFileToReceipt,
  estimateDataUrlBytes,
  isNativeCameraAvailable,
} from '../../services/imageCompressor';

const QUICK_ACTIONS = [
  { id: 'credit', label: 'تسجيل دين', icon: Wallet },
  { id: 'payment', label: 'تسجيل دفعة', icon: Banknote },
  { id: 'supplier', label: 'فاتورة مورد', icon: Truck },
  { id: 'expense', label: 'مصروف يومي', icon: Receipt },
  { id: 'low_stock', label: 'تنبيه نقص', icon: AlertCircle },
];

/**
 * Staff Fast Add-Only Hub: strictly create-only (zero edit/delete controls).
 * Uses unified customer searchable dropdown, expense category chips, and supplier payment status + receipt photo.
 */
export function StaffQuickAddView({ profileOverride = null }) {
  const { profile: authProfile } = useAuth();
  const profile = profileOverride || authProfile;
  const { storeName } = useBranding();
  const { showToast } = useToast();
  const { isSubmitting, runWithLock } = useSubmitLock();

  const customersQuery = useFirestoreCollection(COLLECTIONS.CUSTOMERS, {
    maxItems: 200,
    orderField: 'createdAt',
  });

  const [selectedAction, setSelectedAction] = useState(QUICK_ACTIONS[0]);

  // Credit / Payment state (Searchable Customer Dropdown)
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);

  // Supplier state
  const [supplierName, setSupplierName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('paid'); // 'paid' | 'credit'
  const [paidAmountValue, setPaidAmountValue] = useState('');
  const [receiptBase64, setReceiptBase64] = useState('');
  const [compressing, setCompressing] = useState(false);
  const receiptInputRef = useRef(null);

  // Expense state
  const [expenseCategory, setExpenseCategory] = useState(EXPENSE_CATEGORIES[0]);

  // Low-stock state
  const [lowStockName, setLowStockName] = useState('');
  const [lowStockUrgency, setLowStockUrgency] = useState(LOW_STOCK_URGENCIES.URGENT);

  // Shared amount & note state
  const [amountValue, setAmountValue] = useState('');
  const [noteValue, setNoteValue] = useState('');

  const selectedCustomer = useMemo(
    () => customersQuery.items.find((c) => c.id === selectedCustomerId) || null,
    [customersQuery.items, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const qPhone = normalizeAlgerianPhone(customerSearch);
    return customersQuery.items.filter((c) => {
      const name = String(c.fullName || c.customerName || '').toLowerCase();
      const phone = normalizeAlgerianPhone(c.phone || '');
      return !q || name.includes(q) || (qPhone && phone.includes(qPhone));
    });
  }, [customersQuery.items, customerSearch]);

  const isCreditAction = selectedAction.id === 'credit' || selectedAction.id === 'payment';
  const isSupplierAction = selectedAction.id === 'supplier';
  const isExpenseAction = selectedAction.id === 'expense';
  const isLowStockAction = selectedAction.id === 'low_stock';

  const effectiveSupplierPaid =
    paymentStatus === 'paid' ? Number(amountValue) || 0 : Number(paidAmountValue) || 0;
  const supplierRemainingPreview = computeRemainingDebt(amountValue, effectiveSupplierPaid);

  const handleCaptureReceipt = async () => {
    if (isNativeCameraAvailable()) {
      setCompressing(true);
      try {
        const compressed = await captureNativeReceiptPhoto();
        if (compressed) {
          setReceiptBase64(compressed);
          showToast({ message: 'تم التقاط وضغط صورة الوصل بنجاح.', type: 'info' });
        }
      } catch (err) {
        showToast({ message: err.message || 'تعذّر التقاط صورة الوصل.', type: 'error' });
      } finally {
        setCompressing(false);
      }
      return;
    }
    receiptInputRef.current?.click();
  };

  const handleReceiptFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressFileToReceipt(file);
      setReceiptBase64(compressed);
      showToast({ message: 'تم ضغط صورة الوصل (<120 كيلوبايت) بنجاح.', type: 'info' });
    } catch (err) {
      showToast({ message: err.message || 'تعذّر ضغط صورة الوصل.', type: 'error' });
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      if (!isFirebaseConfigured || !db) {
        showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
        return;
      }

      try {
        if (isCreditAction) {
          if (!selectedCustomerId) {
            showToast({ message: 'يرجى اختيار الزبون من القائمة أولاً.', type: 'error' });
            return;
          }
          const numericAmount = Number(amountValue);
          if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            showToast({ message: 'يرجى إدخال مبلغ صحيح أكبر من الصفر.', type: 'error' });
            return;
          }

          await recordCreditTransaction({
            customerId: selectedCustomerId,
            type:
              selectedAction.id === 'payment'
                ? CREDIT_TX_TYPES.PAYMENT
                : CREDIT_TX_TYPES.DEBT,
            amount: numericAmount,
            note: noteValue,
            profile,
          });
          await triggerLightHaptic();
          setAmountValue('');
          setNoteValue('');
          showToast({ message: `تم ${selectedAction.label} بنجاح.`, type: 'success' });
        } else if (isSupplierAction) {
          await createSupplierInvoice({
            supplierName,
            totalAmount: amountValue,
            paidAmount: effectiveSupplierPaid,
            note: noteValue,
            receiptBase64,
            profile,
            storeName,
          });
          await triggerLightHaptic();
          setSupplierName('');
          setAmountValue('');
          setPaidAmountValue('');
          setPaymentStatus('paid');
          setReceiptBase64('');
          setNoteValue('');
          showToast({ message: 'تم تسجيل فاتورة المورد بنجاح.', type: 'success' });
        } else if (isExpenseAction) {
          await createExpense({
            category: expenseCategory,
            amount: amountValue,
            note: noteValue,
            profile,
            storeName,
          });
          await triggerLightHaptic();
          setAmountValue('');
          setNoteValue('');
          showToast({ message: `تم تسجيل مصروف (${expenseCategory}) بنجاح.`, type: 'success' });
        } else if (isLowStockAction) {
          await createLowStockItem({
            itemName: lowStockName,
            urgency: lowStockUrgency,
            note: noteValue,
            profile,
            storeName,
          });
          await triggerLightHaptic();
          setLowStockName('');
          setNoteValue('');
          showToast({ message: 'تم إرسال تنبيه النقص بنجاح.', type: 'success' });
        }
      } catch (err) {
        showToast({
          message: err?.message || 'تعذّر حفظ السجل. تحقق من الاتصال أو الصلاحيات.',
          type: 'error',
        });
      }
    });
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
              onClick={() => {
                setSelectedAction(action);
                setDropdownOpen(false);
              }}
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
        noValidate
      >
        <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-50 flex items-center gap-2">
          <PlusCircle className="w-5 h-5 text-emerald-600" aria-hidden="true" />
          <span>{selectedAction.label}</span>
        </h3>

        {/* 1. Credit / Payment: Searchable Customer Dropdown + "+ زبون جديد" */}
        {isCreditAction && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="quick-customer-search"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                اختر الزبون المسجّل *
              </label>
              <button
                type="button"
                onClick={() => setAddCustomerOpen(true)}
                className="min-h-[44px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold text-xs inline-flex items-center gap-1 transition"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>+ زبون جديد</span>
              </button>
            </div>

            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="quick-customer-search"
                type="search"
                role="combobox"
                aria-expanded={dropdownOpen}
                aria-controls="quick-customer-listbox"
                value={customerSearch}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setCustomerSearch(e.target.value);
                  setSelectedCustomerId('');
                  setDropdownOpen(true);
                }}
                placeholder="ابحث باسم الزبون أو رقم الهاتف..."
                className="w-full min-h-[48px] ps-10 pe-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              {dropdownOpen && (
                <ul
                  id="quick-customer-listbox"
                  role="listbox"
                  className="mt-1.5 max-h-52 overflow-y-auto rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shadow-lg divide-y divide-slate-100 dark:divide-slate-800/80"
                >
                  {customersQuery.loading ? (
                    <li className="px-4 py-3 text-xs text-slate-500">جاري تحميل الزبائن...</li>
                  ) : filteredCustomers.length === 0 ? (
                    <li className="px-4 py-3 text-xs text-slate-500 flex items-center justify-between gap-2">
                      <span>لا يوجد زبون مطابق.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDropdownOpen(false);
                          setAddCustomerOpen(true);
                        }}
                        className="font-bold text-emerald-600 dark:text-emerald-400"
                      >
                        + زبون جديد
                      </button>
                    </li>
                  ) : (
                    filteredCustomers.map((c) => {
                      const cName = c.fullName || c.customerName || 'زبون';
                      const isSelected = c.id === selectedCustomerId;
                      return (
                        <li key={c.id} role="option" aria-selected={isSelected}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(c.id);
                              setCustomerSearch(cName);
                              setDropdownOpen(false);
                            }}
                            className={`w-full min-h-[48px] px-3.5 py-2 flex items-center justify-between gap-2 text-start transition ${
                              isSelected
                                ? 'bg-emerald-50 dark:bg-emerald-950/60'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-900'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                {cName}
                              </p>
                              {c.phone && (
                                <PhoneNumber
                                  value={c.phone}
                                  className="text-[11px] text-slate-500 dark:text-slate-400"
                                />
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <MoneyAmount
                                amount={c.currentBalance || 0}
                                className="text-xs text-emerald-700 dark:text-emerald-400"
                              />
                              {isSelected && <Check className="w-4 h-4 text-emerald-600" />}
                            </div>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>

            {selectedCustomer && (
              <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3.5 py-2 flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900 dark:text-emerald-200 truncate">
                  الزبون المحدد: {selectedCustomer.fullName || selectedCustomer.customerName}
                </span>
                <MoneyAmount
                  amount={selectedCustomer.currentBalance || 0}
                  className="text-emerald-700 dark:text-emerald-300 shrink-0"
                />
              </div>
            )}
          </div>
        )}

        {/* 2. Supplier Invoice: Name + Payment Status (مدفوع / كريدي) + Optional Receipt Photo */}
        {isSupplierAction && (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="quick-supplier-name"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                اسم المورد *
              </label>
              <input
                id="quick-supplier-name"
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="مثال: موزع المشروبات"
                maxLength={120}
                className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                حالة الدفع
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentStatus('paid');
                    setPaidAmountValue('');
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
          </div>
        )}

        {/* 3. Daily Expense: Unified Category Chips */}
        {isExpenseAction && (
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">فئة المصروف</p>
            <div className="flex flex-wrap gap-2">
              {EXPENSE_CATEGORIES.map((cat) => {
                const selected = expenseCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setExpenseCategory(cat)}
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
        )}

        {/* 4. Low Stock: Item Name + Urgency */}
        {isLowStockAction && (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="quick-low-stock-name"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                اسم المنتج الناقص *
              </label>
              <input
                id="quick-low-stock-name"
                type="text"
                value={lowStockName}
                onChange={(e) => setLowStockName(e.target.value)}
                placeholder="مثال: حليب كونديا 1 لتر"
                maxLength={120}
                className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[LOW_STOCK_URGENCIES.URGENT, LOW_STOCK_URGENCIES.NORMAL].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setLowStockUrgency(u)}
                  className={`min-h-[48px] rounded-xl text-xs font-extrabold border transition ${
                    lowStockUrgency === u
                      ? u === LOW_STOCK_URGENCIES.URGENT
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Amount field for Credit, Payment, Supplier, Expense */}
        {!isLowStockAction && (
          <div>
            <label
              htmlFor="staff-entry-amount"
              className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              {isSupplierAction
                ? `المبلغ الإجمالي (${APP_CONFIG.CURRENCY}) *`
                : `المبلغ (${APP_CONFIG.CURRENCY}) *`}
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

        {/* Optional partial paid amount + receipt photo for Supplier */}
        {isSupplierAction && (
          <div className="space-y-3">
            {paymentStatus === 'credit' && (
              <>
                <div>
                  <label
                    htmlFor="quick-supplier-paid"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    دفعة نقدية أولية (اختياري - {APP_CONFIG.CURRENCY})
                  </label>
                  <input
                    id="quick-supplier-paid"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    dir="ltr"
                    value={paidAmountValue}
                    onChange={(e) => setPaidAmountValue(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-left font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-900 dark:text-amber-200">
                    المتبقي للمورد (كريدي):
                  </span>
                  <MoneyAmount
                    amount={supplierRemainingPreview}
                    className="text-amber-800 dark:text-amber-300"
                  />
                </div>
              </>
            )}

            <div className="space-y-2">
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleReceiptFileChange}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={compressing}
                  onClick={handleCaptureReceipt}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  <span>
                    {compressing
                      ? 'جاري ضغط صورة الوصل...'
                      : receiptBase64
                        ? 'تغيير صورة الوصل/البون'
                        : 'إرفاق / التقاط صورة الوصل (اختياري)'}
                  </span>
                </button>
                {receiptBase64 && (
                  <button
                    type="button"
                    onClick={() => setReceiptBase64('')}
                    aria-label="إزالة صورة الوصل"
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
                    alt="معاينة صورة الوصل"
                    className="w-12 h-12 object-cover rounded-lg shrink-0"
                  />
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    صورة البون جاهزة (
                    <span dir="ltr" className="inline-block tabular-nums">
                      {Math.max(1, Math.round(estimateDataUrlBytes(receiptBase64) / 1024))} KB
                    </span>
                    )
                  </span>
                </div>
              )}
            </div>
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
          disabled={isSubmitting || compressing}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base inline-flex items-center justify-center gap-2 transition"
        >
          <Send className="w-5 h-5" aria-hidden="true" />
          <span>{isSubmitting ? 'جاري الحفظ...' : `حفظ ${selectedAction.label}`}</span>
        </button>
      </form>

      <AddCustomerModal
        open={addCustomerOpen}
        onClose={() => setAddCustomerOpen(false)}
        profile={profile}
        defaultCreditLimit={APP_CONFIG.DEFAULT_CREDIT_LIMIT}
      />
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
          className="min-h-[48px] px-4 rounded-xl bg-emerald-600 text-white font-bold text-xs inline-flex items-center gap-1.5"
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
  const { isSubmitting, runWithLock } = useSubmitLock();
  const [cashCounted, setCashCounted] = useState('');
  const [note, setNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleCloseShift = (e) => {
    e.preventDefault();
    if (!isFirebaseConfigured || !db) {
      showToast({ message: 'اتصال Firebase غير مهيأ بعد.', type: 'error' });
      return;
    }

    const numericCash = Number(cashCounted);
    if (cashCounted === '' || !Number.isFinite(numericCash) || numericCash < 0) {
      showToast({ message: 'يرجى إدخال المبلغ الموجود في الصندوق بشكل صحيح.', type: 'error' });
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmClose = async () => {
    const numericCash = Number(cashCounted);
    await runWithLock(async () => {
      try {
        await addDoc(collection(db, COLLECTIONS.SHIFT_CLOSINGS), {
          cashCounted: numericCash,
          note: note.trim(),
          createdBy: profile.uid,
          createdByName: profile.name,
          createdAt: serverTimestamp(),
        });
        await triggerLightHaptic();
        setCashCounted('');
        setNote('');
        setConfirmOpen(false);
        showToast({ message: 'تم إغلاق المناوبة وإرسال التقرير للمالك.', type: 'success' });
      } catch {
        setConfirmOpen(false);
        showToast({ message: 'تعذّر تسجيل إغلاق المناوبة.', type: 'error' });
      }
    });
  };

  return (
    <>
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
          disabled={isSubmitting}
          className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition"
        >
          {isSubmitting ? 'جاري الحفظ...' : 'تأكيد إغلاق المناوبة'}
        </button>
      </form>

      <ConfirmModal
        open={confirmOpen}
        title="تأكيد إغلاق المناوبة"
        message={`هل أنت متأكد من إغلاق المناوبة بمبلغ ${cashCounted || 0} ${APP_CONFIG.CURRENCY}؟ لا يمكن التعديل بعد الحفظ.`}
        confirmLabel="تأكيد"
        cancelLabel="إلغاء"
        variant="warning"
        isSubmitting={isSubmitting}
        onConfirm={handleConfirmClose}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
