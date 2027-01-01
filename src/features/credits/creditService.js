import {
  addDoc,
  collection,
  doc,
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
import {
  APP_CONFIG,
  COLLECTIONS,
  CREDIT_TX_TYPES,
  ROLES,
  SETTINGS_DOCS,
} from '../../config/appConfig';
import {
  computeNextBalance,
  isValidAlgerianPhone,
  normalizeAlgerianPhone,
  recomputeBalanceAfterTxDelete,
  recomputeBalanceAfterTxEdit,
  roundCurrency,
} from './creditUtils';
import { notifyOperation } from '../../services/notifier';
import { sendToGoogleSheetsBackup } from '../../services/sheetsBackup';
import { buildAttribution } from '../../utils/listFilters';

function assertOwner(profile) {
  if (profile?.role !== ROLES.OWNER) {
    throw new Error('هذا الإجراء متاح للمالك فقط.');
  }
}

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
    ...buildAttribution(profile),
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
      ...buildAttribution(profile),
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
    ...buildAttribution(profile),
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

/**
 * Owner-only: updates an existing customer's profile fields (keeps attribution immutable).
 */
export async function updateCustomer({
  customerId,
  fullName,
  phone,
  creditLimit,
  nextDueDate = '',
  notes = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!customerId) {
    throw new Error('معرّف الزبون غير صالح.');
  }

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

  await updateDoc(doc(firestore, COLLECTIONS.CUSTOMERS, customerId), {
    fullName: cleanName,
    phone: cleanPhone,
    creditLimit: numericLimit,
    nextDueDate: String(nextDueDate || '').trim(),
    notes: String(notes || '').trim(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Owner-only: deletes a customer and all linked credit transactions in atomic batches
 * so total ledger balances stay 100% accurate.
 */
export async function deleteCustomer({ customerId, customerName = '', profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!customerId) {
    throw new Error('معرّف الزبون غير صالح.');
  }

  const refsByKey = new Map();
  const txQuery = query(
    collection(firestore, COLLECTIONS.CREDIT_TRANSACTIONS),
    where('customerId', '==', customerId)
  );
  const txSnapshot = await getDocs(txQuery);
  for (const snap of txSnapshot.docs || []) {
    const key = snap.id || snap.ref?.id || snap.ref;
    refsByKey.set(key, snap.ref);
  }

  const cleanName = String(customerName || '').trim();
  if (cleanName) {
    const txByNameQuery = query(
      collection(firestore, COLLECTIONS.CREDIT_TRANSACTIONS),
      where('customerName', '==', cleanName)
    );
    const byNameSnapshot = await getDocs(txByNameQuery);
    for (const snap of byNameSnapshot.docs || []) {
      const data = typeof snap.data === 'function' ? snap.data() : {};
      // Only cascade-delete records belonging to this customer or legacy orphaned records missing customerId
      if (!data?.customerId || data.customerId === customerId) {
        const key = snap.id || snap.ref?.id || snap.ref;
        refsByKey.set(key, snap.ref);
      }
    }
  }

  const txRefs = Array.from(refsByKey.values());
  const customerRef = doc(firestore, COLLECTIONS.CUSTOMERS, customerId);

  const CHUNK_SIZE = 450;
  for (let i = 0; i < txRefs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(firestore);
    const slice = txRefs.slice(i, i + CHUNK_SIZE);
    for (const ref of slice) {
      batch.delete(ref);
    }
    const isLastChunk = i + CHUNK_SIZE >= txRefs.length;
    if (isLastChunk) {
      batch.delete(customerRef);
    }
    await batch.commit();
  }

  if (txRefs.length === 0) {
    const batch = writeBatch(firestore);
    batch.delete(customerRef);
    await batch.commit();
  }

  return { customerId, deletedTransactionsCount: txRefs.length };
}

/**
 * Owner-only: atomically updates a credit transaction and recalculates the related
 * customer's `currentBalance` inside a Firestore runTransaction.
 */
export async function updateCreditTransaction({
  transactionId,
  type,
  amount,
  dueDate = '',
  note = '',
  profile,
}) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!transactionId) {
    throw new Error('معرّف العملية غير صالح.');
  }
  if (type !== CREDIT_TX_TYPES.DEBT && type !== CREDIT_TX_TYPES.PAYMENT) {
    throw new Error('نوع العملية غير صالح.');
  }
  const numericAmount = roundCurrency(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new Error('يرجى إدخال مبلغ صحيح أكبر من الصفر.');
  }

  const txRef = doc(firestore, COLLECTIONS.CREDIT_TRANSACTIONS, transactionId);

  return await runTransaction(firestore, async (transaction) => {
    const txSnap = await transaction.get(txRef);
    if (!txSnap.exists()) {
      throw new Error('العملية غير موجودة في قاعدة البيانات.');
    }

    const txData = txSnap.data();
    const customerId = txData.customerId || '';
    const customerRef = customerId
      ? doc(firestore, COLLECTIONS.CUSTOMERS, customerId)
      : null;
    const customerSnap = customerRef ? await transaction.get(customerRef) : null;

    const cleanDueDate = String(dueDate || '').trim();
    const cleanNote = String(note || '').trim();

    transaction.update(txRef, {
      type,
      amount: numericAmount,
      dueDate: cleanDueDate,
      note: cleanNote,
      updatedAt: serverTimestamp(),
    });

    let nextBalance = null;
    if (customerRef && customerSnap?.exists()) {
      const customerData = customerSnap.data();
      nextBalance = recomputeBalanceAfterTxEdit(
        customerData.currentBalance || 0,
        txData.type,
        txData.amount,
        type,
        numericAmount
      );
      const customerUpdate = {
        currentBalance: nextBalance,
        updatedAt: serverTimestamp(),
      };
      if (cleanDueDate) {
        customerUpdate.nextDueDate = cleanDueDate;
      }
      transaction.update(customerRef, customerUpdate);
    }

    return {
      transactionId,
      nextBalance,
    };
  });
}

/**
 * Owner-only: atomically deletes a credit transaction and reverses its effect on the
 * related customer's `currentBalance` inside a Firestore runTransaction.
 */
export async function deleteCreditTransaction({ transactionId, profile }) {
  const firestore = ensureDb();
  assertOwner(profile);

  if (!transactionId) {
    throw new Error('معرّف العملية غير صالح.');
  }

  const txRef = doc(firestore, COLLECTIONS.CREDIT_TRANSACTIONS, transactionId);

  return await runTransaction(firestore, async (transaction) => {
    const txSnap = await transaction.get(txRef);
    if (!txSnap.exists()) {
      throw new Error('العملية غير موجودة في قاعدة البيانات.');
    }

    const txData = txSnap.data();
    const customerId = txData.customerId || '';
    const customerRef = customerId
      ? doc(firestore, COLLECTIONS.CUSTOMERS, customerId)
      : null;
    const customerSnap = customerRef ? await transaction.get(customerRef) : null;

    transaction.delete(txRef);

    let nextBalance = null;
    if (customerRef && customerSnap?.exists()) {
      const customerData = customerSnap.data();
      nextBalance = recomputeBalanceAfterTxDelete(
        customerData.currentBalance || 0,
        txData.type,
        txData.amount
      );
      transaction.update(customerRef, {
        currentBalance: nextBalance,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      transactionId,
      nextBalance,
    };
  });
}
