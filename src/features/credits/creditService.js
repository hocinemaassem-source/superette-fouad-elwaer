import {
  addDoc,
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../../firebase/config';
import {
  APP_CONFIG,
  COLLECTIONS,
  CREDIT_TX_TYPES,
  SETTINGS_DOCS,
} from '../../config/appConfig';
import {
  computeNextBalance,
  isValidAlgerianPhone,
  normalizeAlgerianPhone,
  roundCurrency,
} from './creditUtils';
import { notifyOperation } from '../../services/notifier';
import { sendToGoogleSheetsBackup } from '../../services/sheetsBackup';

function ensureDb() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('اتصال Firebase غير مهيأ. يرجى إعداد متغيرات البيئة.');
  }
  return db;
}

/**
 * Creates a new customer credit account in `customers`.
 */
export async function createCustomer({
  fullName,
  phone,
  creditLimit = APP_CONFIG.DEFAULT_CREDIT_LIMIT,
  nextDueDate = '',
  notes = '',
  profile,
}) {
  const firestore = ensureDb();
  const cleanName = String(fullName || '').trim();
  const cleanPhone = normalizeAlgerianPhone(phone);
  const numericLimit = roundCurrency(creditLimit);

  if (cleanName.length < 2) {
    throw new Error('يرجى إدخال الاسم الكامل للزبون (حرفين على الأقل).');
  }
  if (!isValidAlgerianPhone(cleanPhone)) {
    throw new Error('رقم الهاتف الجزائري غير صالح (يجب أن يتكون من 10 أرقام ويبدأ بـ 05 أو 06 أو 07).');
  }
  if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
    throw new Error('يرجى إدخال سقف كريدي صحيح أكبر من الصفر.');
  }

  const docRef = await addDoc(collection(firestore, COLLECTIONS.CUSTOMERS), {
    fullName: cleanName,
    phone: cleanPhone,
    creditLimit: numericLimit,
    currentBalance: 0,
    nextDueDate: String(nextDueDate || '').trim(),
    notes: String(notes || '').trim(),
    active: true,
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  return docRef.id;
}

/**
 * Atomically records an immutable credit transaction (`DEBT` or `PAYMENT`)
 * and updates `customers/{customerId}.currentBalance` using Firestore runTransaction.
 */
export async function recordCreditTransaction({
  customerId,
  type,
  amount,
  dueDate = '',
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  const numericAmount = roundCurrency(amount);

  if (!customerId) {
    throw new Error('يرجى اختيار الزبون أولاً.');
  }
  if (type !== CREDIT_TX_TYPES.DEBT && type !== CREDIT_TX_TYPES.PAYMENT) {
    throw new Error('نوع العملية غير صالح.');
  }
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('يرجى إدخال مبلغ صحيح أكبر من الصفر.');
  }

  const customerRef = doc(firestore, COLLECTIONS.CUSTOMERS, customerId);
  const txRef = doc(collection(firestore, COLLECTIONS.CREDIT_TRANSACTIONS));

  const result = await runTransaction(firestore, async (transaction) => {
    const customerSnap = await transaction.get(customerRef);
    if (!customerSnap.exists()) {
      throw new Error('حساب الزبون غير موجود في قاعدة البيانات.');
    }

    const customerData = customerSnap.data();
    const currentBalance = roundCurrency(customerData.currentBalance || 0);
    const nextBalance = computeNextBalance(currentBalance, type, numericAmount);

    const customerName = customerData.fullName || customerData.customerName || 'زبون';
    const cleanDueDate = String(dueDate || '').trim();

    transaction.set(txRef, {
      customerId,
      customerName,
      type,
      amount: numericAmount,
      dueDate: cleanDueDate,
      note: String(note || '').trim(),
      staffId: profile.uid,
      staffName: profile.name,
      createdBy: profile.uid,
      createdByName: profile.name,
      createdAt: serverTimestamp(),
    });

    const customerUpdate = {
      currentBalance: nextBalance,
      lastTransactionId: txRef.id,
      updatedAt: serverTimestamp(),
    };
    if (cleanDueDate) {
      customerUpdate.nextDueDate = cleanDueDate;
    }

    transaction.update(customerRef, customerUpdate);

    return {
      transactionId: txRef.id,
      nextBalance,
      customerName,
    };
  });

  const isPayment = type === CREDIT_TX_TYPES.PAYMENT;
  void notifyOperation({
    operationLabel: isPayment ? 'تسديد كريدي' : 'كريدي جديد',
    staffName: profile.name,
    amount: numericAmount,
    details: `${result.customerName} (الرصيد الجديد: ${result.nextBalance} دج)`,
  });

  void sendToGoogleSheetsBackup({
    type: isPayment ? 'CREDIT_PAYMENT' : 'CREDIT_DEBT',
    staffName: profile.name,
    title: result.customerName,
    amount: numericAmount,
    remaining: result.nextBalance,
    note: String(note || '').trim(),
  });

  return {
    transactionId: result.transactionId,
    nextBalance: result.nextBalance,
  };
}

/**
 * Submits an anti-fraud correction request for a saved credit transaction.
 */
export async function submitCorrectionRequest({
  targetDocId,
  reason,
  profile,
}) {
  const firestore = ensureDb();
  const cleanReason = String(reason || '').trim();

  if (!targetDocId) {
    throw new Error('معرّف العملية غير صالح.');
  }
  if (cleanReason.length < 3) {
    throw new Error('يرجى كتابة سبب طلب التصحيح بوضوح (3 أحرف على الأقل).');
  }

  const docRef = await addDoc(collection(firestore, COLLECTIONS.CORRECTION_REQUESTS), {
    targetCollection: COLLECTIONS.CREDIT_TRANSACTIONS,
    targetDocId,
    reason: cleanReason,
    status: 'pending',
    createdBy: profile.uid,
    createdByName: profile.name,
    createdAt: serverTimestamp(),
  });

  void notifyOperation({
    operationLabel: 'طلب تصحيح عملية',
    staffName: profile.name,
    amount: null,
    details: cleanReason,
  });

  return docRef.id;
}

/**
 * Owner-only update for credit ledger settings (`settings/credits`).
 */
export async function updateCreditSettings({ strictLimit, defaultCreditLimit }) {
  const firestore = ensureDb();
  await setDoc(
    doc(firestore, COLLECTIONS.SETTINGS, SETTINGS_DOCS.CREDITS),
    {
      strictLimit: Boolean(strictLimit),
      defaultCreditLimit: roundCurrency(defaultCreditLimit || APP_CONFIG.DEFAULT_CREDIT_LIMIT),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
