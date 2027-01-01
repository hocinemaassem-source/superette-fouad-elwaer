import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import { APP_CONFIG, COLLECTIONS, ROLES } from '../../config/appConfig';
import { roundCurrency } from '../credits/creditUtils';
import { notifyOperation } from '../../services/notifier';
import { sendToGoogleSheetsBackup } from '../../services/sheetsBackup';
import {
  EXPENSE_CATEGORIES,
  LOW_STOCK_URGENCIES,
  computeRemainingDebt,
  computeShiftNetSummary,
} from './operationsUtils';
import { buildAttribution } from '../../utils/listFilters';

function ensureDb() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('اتصال Firebase غير مهيأ. يرجى إعداد متغيرات البيئة.');
  }
  return db;
}

function assertOwner(profile) {
  if (profile?.role !== ROLES.OWNER) {
    throw new Error('هذا الإجراء متاح للمالك فقط.');
  }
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
    ...buildAttribution(profile),
    createdAt: serverTimestamp(),
  });

  if (hasReceipt) {
    await setDoc(doc(firestore, COLLECTIONS.RECEIPT_IMAGES, invoiceId), {
      invoiceId,
      imageBase64: receiptBase64,
      ...buildAttribution(profile),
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
    ...buildAttribution(profile),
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
    ...buildAttribution(profile),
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
    ...buildAttribution(profile),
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

/**
 * Owner-only: atomically updates a supplier invoice and recalculates `remainingDebt`
 * and `paid` inside a Firestore runTransaction so supplier totals stay 100% accurate.
 */
export async function updateSupplierInvoice({
  invoiceId,
  supplierName,
  totalAmount,
  paidAmount = 0,
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!invoiceId) {
    throw new Error('معرّف الفاتورة غير صالح.');
  }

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

  const invoiceRef = doc(firestore, COLLECTIONS.SUPPLIER_INVOICES, invoiceId);
  const remainingDebt = computeRemainingDebt(total, paid);

  return await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(invoiceRef);
    if (!snap.exists()) {
      throw new Error('الفاتورة غير موجودة في قاعدة البيانات.');
    }

    transaction.update(invoiceRef, {
      supplierName: cleanSupplier,
      amount: total,
      totalAmount: total,
      paidAmount: paid,
      remainingDebt,
      paid: remainingDebt <= 0,
      note: String(note || '').trim(),
      updatedAt: serverTimestamp(),
    });

    return { invoiceId, remainingDebt };
  });
}

/**
 * Owner-only: atomically deletes a supplier invoice and its linked receipt image
 * (if present) inside a Firestore runTransaction so supplier debt totals stay accurate.
 */
export async function deleteSupplierInvoice({ invoiceId, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!invoiceId) {
    throw new Error('معرّف الفاتورة غير صالح.');
  }

  const invoiceRef = doc(firestore, COLLECTIONS.SUPPLIER_INVOICES, invoiceId);

  return await runTransaction(firestore, async (transaction) => {
    const invoiceSnap = await transaction.get(invoiceRef);
    if (!invoiceSnap.exists()) {
      throw new Error('الفاتورة غير موجودة في قاعدة البيانات.');
    }

    const invoiceData = invoiceSnap.data() || {};
    const receiptDocId = invoiceData.receiptImageId || invoiceId;
    const shouldCheckReceipt = Boolean(invoiceData.hasReceipt || invoiceData.receiptImageId);
    const receiptRef = doc(firestore, COLLECTIONS.RECEIPT_IMAGES, receiptDocId);
    const receiptSnap = shouldCheckReceipt ? await transaction.get(receiptRef) : null;

    transaction.delete(invoiceRef);
    if (receiptSnap?.exists()) {
      transaction.delete(receiptRef);
    }

    return { invoiceId };
  });
}

/**
 * Owner-only: cascade-deletes all invoices (and any linked receipt images) belonging
 * to a given supplier name using batched writes so no orphaned supplier records remain.
 */
export async function deleteSupplierInvoicesByName({ supplierName, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  const cleanSupplier = String(supplierName || '').trim();
  if (!cleanSupplier) {
    throw new Error('اسم المورد غير صالح.');
  }

  const invQuery = query(
    collection(firestore, COLLECTIONS.SUPPLIER_INVOICES),
    where('supplierName', '==', cleanSupplier)
  );
  const invSnapshot = await getDocs(invQuery);

  const refsToDelete = [];
  let deletedInvoicesCount = 0;
  let deletedReceiptsCount = 0;

  for (const snap of invSnapshot.docs || []) {
    refsToDelete.push(snap.ref);
    deletedInvoicesCount += 1;

    const data = typeof snap.data === 'function' ? snap.data() : {};
    const receiptDocId = data?.receiptImageId || snap.id;
    if (receiptDocId && (data?.hasReceipt || data?.receiptImageId)) {
      refsToDelete.push(doc(firestore, COLLECTIONS.RECEIPT_IMAGES, receiptDocId));
      deletedReceiptsCount += 1;
    }
  }

  const CHUNK_SIZE = 450;
  for (let i = 0; i < refsToDelete.length; i += CHUNK_SIZE) {
    const batch = writeBatch(firestore);
    const slice = refsToDelete.slice(i, i + CHUNK_SIZE);
    for (const ref of slice) {
      batch.delete(ref);
    }
    await batch.commit();
  }

  return {
    supplierName: cleanSupplier,
    deletedInvoicesCount,
    deletedReceiptsCount,
  };
}

/**
 * Owner-only: updates an existing expense record (keeps attribution immutable).
 */
export async function updateExpense({
  expenseId,
  category,
  amount,
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!expenseId) {
    throw new Error('معرّف المصروف غير صالح.');
  }

  const cleanCategory = EXPENSE_CATEGORIES.includes(category) ? category : 'متفرقات';
  const numericAmount = roundCurrency(amount);

  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('يرجى إدخال مبلغ المصروف بشكل صحيح.');
  }

  await updateDoc(doc(firestore, COLLECTIONS.EXPENSES, expenseId), {
    title: cleanCategory,
    category: cleanCategory,
    amount: numericAmount,
    note: String(note || '').trim(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Owner-only: deletes an expense record.
 */
export async function deleteExpense({ expenseId, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!expenseId) {
    throw new Error('معرّف المصروف غير صالح.');
  }

  await deleteDoc(doc(firestore, COLLECTIONS.EXPENSES, expenseId));
}

/**
 * Owner-only: updates a low-stock item record.
 */
export async function updateLowStockItem({
  itemId,
  itemName,
  urgency = LOW_STOCK_URGENCIES.NORMAL,
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!itemId) {
    throw new Error('معرّف المنتج غير صالح.');
  }

  const cleanItem = String(itemName || '').trim();
  const cleanUrgency =
    urgency === LOW_STOCK_URGENCIES.URGENT
      ? LOW_STOCK_URGENCIES.URGENT
      : LOW_STOCK_URGENCIES.NORMAL;

  if (cleanItem.length < 2) {
    throw new Error('يرجى إدخال اسم المنتج الناقص.');
  }

  await updateDoc(doc(firestore, COLLECTIONS.LOW_STOCK, itemId), {
    itemName: cleanItem,
    urgency: cleanUrgency,
    note: String(note || '').trim(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Owner-only: deletes a low-stock item record.
 */
export async function deleteLowStockItem({ itemId, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!itemId) {
    throw new Error('معرّف المنتج غير صالح.');
  }

  await deleteDoc(doc(firestore, COLLECTIONS.LOW_STOCK, itemId));
}

/**
 * Owner-only: atomically updates a shift closing record and recalculates `netShiftBalance`
 * based on its recorded daily totals.
 */
export async function updateShiftClosing({
  shiftId,
  cashInDrawer,
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!shiftId) {
    throw new Error('معرّف إغلاق المناوبة غير صالح.');
  }

  const numericCash = roundCurrency(cashInDrawer);
  if (!Number.isFinite(numericCash) || numericCash < 0) {
    throw new Error('يرجى إدخال المبلغ النقدي في الصندوق بشكل صحيح.');
  }

  const shiftRef = doc(firestore, COLLECTIONS.SHIFT_CLOSINGS, shiftId);

  return await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(shiftRef);
    if (!snap.exists()) {
      throw new Error('سجل إغلاق المناوبة غير موجود في قاعدة البيانات.');
    }

    const existing = snap.data();
    const summary = computeShiftNetSummary({
      cashInDrawer: numericCash,
      todaysCreditPayments: existing.todaysCreditPayments || 0,
      todaysSupplierPaid: existing.todaysSupplierPaid || 0,
      todaysExpenses: existing.todaysExpenses || 0,
    });

    transaction.update(shiftRef, {
      cashCounted: summary.cashInDrawer,
      cashInDrawer: summary.cashInDrawer,
      netShiftBalance: summary.netShiftBalance,
      note: String(note || '').trim(),
      updatedAt: serverTimestamp(),
    });

    return { id: shiftId, summary };
  });
}

/**
 * Owner-only: deletes a shift closing record.
 */
export async function deleteShiftClosing({ shiftId, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!shiftId) {
    throw new Error('معرّف إغلاق المناوبة غير صالح.');
  }

  await deleteDoc(doc(firestore, COLLECTIONS.SHIFT_CLOSINGS, shiftId));
}
