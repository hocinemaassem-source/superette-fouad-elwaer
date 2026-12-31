import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import { APP_CONFIG, COLLECTIONS } from '../../config/appConfig';
import { roundCurrency } from '../credits/creditUtils';
import { notifyOperation } from '../../services/notifier';
import { sendToGoogleSheetsBackup } from '../../services/sheetsBackup';
import {
  EXPENSE_CATEGORIES,
  LOW_STOCK_URGENCIES,
  computeRemainingDebt,
  computeShiftNetSummary,
} from './operationsUtils';

function ensureDb() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('اتصال Firebase غير مهيأ. يرجى إعداد متغيرات البيئة.');
  }
  return db;
}

/**
 * Logs a supplier invoice into `supplier_invoices/{invoiceId}` and stores optional
 * compressed receipt image (<120KB Base64) separately in `receipt_images/{invoiceId}`.
 */
export async function createSupplierInvoice({
  supplierName,
  totalAmount,
  paidAmount = 0,
  note = '',
  receiptBase64 = '',
  profile,
  storeName = APP_CONFIG.APP_NAME,
}) {
  const firestore = ensureDb();
  const cleanSupplier = String(supplierName || '').trim();
  const total = roundCurrency(totalAmount);
  const paid = roundCurrency(paidAmount || 0);

  if (cleanSupplier.length < 2) {
    throw new Error('يرجى إدخال اسم المورد (حرفين على الأقل).');
  }
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error('يرجى إدخال المبلغ الإجمالي للفاتورة بشكل صحيح.');
  }
  if (!Number.isFinite(paid) || paid < 0 || paid > total) {
    throw new Error('المبلغ المدفوع يجب أن يكون بين 0 والمبلغ الإجمالي.');
  }
  if (receiptBase64 && receiptBase64.length > APP_CONFIG.RECEIPT_MAX_BASE64_LENGTH) {
    throw new Error('حجم صورة البون يتجاوز الحد المسموح (120 كيلوبايت).');
  }

  const remainingDebt = computeRemainingDebt(total, paid);
  const invoiceRef = doc(collection(firestore, COLLECTIONS.SUPPLIER_INVOICES));
  const invoiceId = invoiceRef.id;
  const hasReceipt = Boolean(receiptBase64);

  await setDoc(invoiceRef, {
    supplierName: cleanSupplier,
    amount: total,
    totalAmount: total,
    paidAmount: paid,
    remainingDebt,
    paid: remainingDebt <= 0,
    hasReceipt,
    note: String(note || '').trim(),
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  if (hasReceipt) {
    await setDoc(doc(firestore, COLLECTIONS.RECEIPT_IMAGES, invoiceId), {
      invoiceId,
      imageBase64: receiptBase64,
      createdBy: profile.uid,
      createdByName: profile.name,
      createdAt: serverTimestamp(),
    });
  }

  // Non-blocking dual notification & Google Sheets backup
  void notifyOperation({
    operationLabel: 'فاتورة مورد جديدة',
    storeName,
    staffName: profile.name,
    amount: total,
    details: `${cleanSupplier} (مدفوع: ${paid} دج | متبقي: ${remainingDebt} دج)`,
  });

  void sendToGoogleSheetsBackup({
    type: 'SUPPLIER_INVOICE',
    staffName: profile.name,
    title: cleanSupplier,
    amount: total,
    remaining: remainingDebt,
    note: String(note || '').trim(),
  });

  return { invoiceId, remainingDebt };
}

/**
 * Lazy-loads the compressed receipt image from `receipt_images/{invoiceId}`.
 */
export async function fetchReceiptImage(invoiceId) {
  const firestore = ensureDb();
  const snap = await getDoc(doc(firestore, COLLECTIONS.RECEIPT_IMAGES, invoiceId));
  if (!snap.exists()) return '';
  return snap.data()?.imageBase64 || '';
}

/**
 * Logs a daily store expense into `expenses`.
 */
export async function createExpense({
  category,
  amount,
  note = '',
  profile,
  storeName = APP_CONFIG.APP_NAME,
}) {
  const firestore = ensureDb();
  const cleanCategory = EXPENSE_CATEGORIES.includes(category) ? category : 'متفرقات';
  const numericAmount = roundCurrency(amount);

  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('يرجى إدخال مبلغ المصروف بشكل صحيح.');
  }

  const docRef = await addDoc(collection(firestore, COLLECTIONS.EXPENSES), {
    title: cleanCategory,
    category: cleanCategory,
    amount: numericAmount,
    note: String(note || '').trim(),
    staffName: profile.name,
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  void notifyOperation({
    operationLabel: 'مصروف يومي جديد',
    storeName,
    staffName: profile.name,
    amount: numericAmount,
    details: `${cleanCategory}${note ? ` - ${String(note).trim()}` : ''}`,
  });

  void sendToGoogleSheetsBackup({
    type: 'EXPENSE',
    staffName: profile.name,
    title: cleanCategory,
    amount: numericAmount,
    remaining: 0,
    note: String(note || '').trim(),
  });

  return docRef.id;
}

/**
 * Flags a low-stock product in `low_stock`.
 */
export async function createLowStockItem({
  itemName,
  urgency = LOW_STOCK_URGENCIES.NORMAL,
  note = '',
  profile,
  storeName = APP_CONFIG.APP_NAME,
}) {
  const firestore = ensureDb();
  const cleanItem = String(itemName || '').trim();
  const cleanUrgency =
    urgency === LOW_STOCK_URGENCIES.URGENT
      ? LOW_STOCK_URGENCIES.URGENT
      : LOW_STOCK_URGENCIES.NORMAL;

  if (cleanItem.length < 2) {
    throw new Error('يرجى إدخال اسم المنتج الناقص.');
  }

  const docRef = await addDoc(collection(firestore, COLLECTIONS.LOW_STOCK), {
    itemName: cleanItem,
    urgency: cleanUrgency,
    resolved: false,
    note: String(note || '').trim(),
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  void notifyOperation({
    operationLabel: `تنبيه نقص (${cleanUrgency})`,
    storeName,
    staffName: profile.name,
    amount: null,
    details: `${cleanItem}${note ? ` - ${String(note).trim()}` : ''}`,
  });

  return docRef.id;
}

/**
 * Owner-only action: marks a low-stock item as purchased (`resolved: true`).
 */
export async function markLowStockPurchased(itemId) {
  const firestore = ensureDb();
  await updateDoc(doc(firestore, COLLECTIONS.LOW_STOCK, itemId), {
    resolved: true,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Submits an End-of-Shift Cash Closing into `shift_closings` with automatic daily summary math.
 */
export async function createShiftClosing({
  cashInDrawer,
  todaysCreditPayments = 0,
  todaysSupplierPaid = 0,
  todaysExpenses = 0,
  note = '',
  profile,
  storeName = APP_CONFIG.APP_NAME,
}) {
  const firestore = ensureDb();
  const numericCash = roundCurrency(cashInDrawer);

  if (!Number.isFinite(numericCash) || numericCash < 0) {
    throw new Error('يرجى إدخال المبلغ النقدي في الصندوق بشكل صحيح.');
  }

  const summary = computeShiftNetSummary({
    cashInDrawer: numericCash,
    todaysCreditPayments,
    todaysSupplierPaid,
    todaysExpenses,
  });

  const docRef = await addDoc(collection(firestore, COLLECTIONS.SHIFT_CLOSINGS), {
    cashCounted: summary.cashInDrawer,
    cashInDrawer: summary.cashInDrawer,
    todaysCreditPayments: summary.todaysCreditPayments,
    todaysSupplierPaid: summary.todaysSupplierPaid,
    todaysExpenses: summary.todaysExpenses,
    netShiftBalance: summary.netShiftBalance,
    note: String(note || '').trim(),
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  void notifyOperation({
    operationLabel: 'إغلاق مناوبة يومية',
    storeName,
    staffName: profile.name,
    amount: summary.cashInDrawer,
    details: `الصافي: ${summary.netShiftBalance} دج | تسديدات: ${summary.todaysCreditPayments} دج | مصاريف: ${summary.todaysExpenses} دج`,
  });

  void sendToGoogleSheetsBackup({
    type: 'SHIFT_CLOSING',
    staffName: profile.name,
    title: 'إغلاق الكيسة اليومية',
    amount: summary.cashInDrawer,
    remaining: summary.netShiftBalance,
    note: String(note || '').trim(),
  });

  return { id: docRef.id, summary };
}
