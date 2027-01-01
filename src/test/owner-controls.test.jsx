import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { COLLECTIONS, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';

const mockRunTransaction = vi.fn();
const mockUpdateDoc = vi.fn();
const mockDeleteDoc = vi.fn();
const mockGetDocs = vi.fn();
const mockWriteBatch = vi.fn();
const mockBatchDelete = vi.fn();
const mockBatchCommit = vi.fn();

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: true,
  db: { __mockDb: true },
  auth: null,
  app: null,
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ __collection: name }),
  doc: (...args) => {
    if (args.length === 1 && args[0]?.__collection) {
      return { id: 'gen-1', __collection: args[0].__collection };
    }
    return { id: args[2] || 'doc-1', __collection: args[1] };
  },
  query: (...args) => ({ __query: args }),
  where: (...args) => ({ __where: args }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  runTransaction: (...args) => mockRunTransaction(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  deleteDoc: (...args) => mockDeleteDoc(...args),
  getDocs: (...args) => mockGetDocs(...args),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  setDoc: vi.fn().mockResolvedValue(undefined),
  addDoc: vi.fn().mockResolvedValue({ id: 'new-1' }),
  writeBatch: (...args) => mockWriteBatch(...args),
  onSnapshot: (_ref, onNext) => {
    onNext({ exists: () => false, data: () => ({}) });
    return () => {};
  },
}));

const mockStore = {
  [COLLECTIONS.CUSTOMERS]: [],
  [COLLECTIONS.CREDIT_TRANSACTIONS]: [],
  [COLLECTIONS.SUPPLIER_INVOICES]: [],
  [COLLECTIONS.EXPENSES]: [],
  [COLLECTIONS.LOW_STOCK]: [],
  [COLLECTIONS.SHIFT_CLOSINGS]: [],
};

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => ({
    items: mockStore[collectionName] || [],
    loading: false,
    error: '',
    retry: vi.fn(),
  }),
}));

import {
  recomputeBalanceAfterTxDelete,
  recomputeBalanceAfterTxEdit,
} from '../features/credits/creditUtils';
import {
  deleteCreditTransaction,
  deleteCustomer,
  updateCreditTransaction,
  updateCustomer,
} from '../features/credits/creditService';
import {
  deleteExpense,
  deleteLowStockItem,
  deleteShiftClosing,
  deleteSupplierInvoice,
  updateExpense,
  updateLowStockItem,
  updateShiftClosing,
  updateSupplierInvoice,
} from '../features/operations/operationsService';
import { CreditLedgerPage } from '../features/credits/CreditLedgerPage';
import { SuppliersPage } from '../features/operations/SuppliersPage';
import { ExpensesPage } from '../features/operations/ExpensesPage';
import { LowStockPage } from '../features/operations/LowStockPage';
import { ShiftClosingPage } from '../features/operations/ShiftClosingPage';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';

const OWNER = { uid: 'owner-1', name: 'فؤاد المالك', role: ROLES.OWNER, active: true };
const STAFF = { uid: 'staff-1', name: 'أحمد الموظف', role: ROLES.STAFF, active: true };

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Owner-Only Edit & Delete Controls and Atomic Balance Math', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockStore).forEach((k) => {
      mockStore[k] = [];
    });
    mockUpdateDoc.mockResolvedValue(undefined);
    mockDeleteDoc.mockResolvedValue(undefined);
    mockBatchCommit.mockResolvedValue(undefined);
    mockWriteBatch.mockReturnValue({
      delete: mockBatchDelete,
      commit: mockBatchCommit,
    });
    mockGetDocs.mockResolvedValue({ docs: [] });
  });

  it('recomputes customer balance accurately on edit and delete of DEBT/PAYMENT', () => {
    // Editing DEBT 1000 -> DEBT 1500 when balance is 2000 => 2500
    expect(
      recomputeBalanceAfterTxEdit(2000, CREDIT_TX_TYPES.DEBT, 1000, CREDIT_TX_TYPES.DEBT, 1500)
    ).toBe(2500);
    // Editing DEBT 1000 -> PAYMENT 400 when balance is 2000 => 600
    expect(
      recomputeBalanceAfterTxEdit(2000, CREDIT_TX_TYPES.DEBT, 1000, CREDIT_TX_TYPES.PAYMENT, 400)
    ).toBe(600);
    // Deleting DEBT 750 when balance is 2000 => 1250
    expect(recomputeBalanceAfterTxDelete(2000, CREDIT_TX_TYPES.DEBT, 750)).toBe(1250);
    // Deleting PAYMENT 500 when balance is 2000 => 2500
    expect(recomputeBalanceAfterTxDelete(2000, CREDIT_TX_TYPES.PAYMENT, 500)).toBe(2500);
  });

  it('blocks staff role from calling any owner-only update/delete service', async () => {
    await expect(
      updateCustomer({
        customerId: 'c1',
        fullName: 'كريم',
        phone: '0555123456',
        creditLimit: 5000,
        profile: STAFF,
      })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteCustomer({ customerId: 'c1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
    await expect(
      updateCreditTransaction({
        transactionId: 't1',
        type: CREDIT_TX_TYPES.DEBT,
        amount: 500,
        profile: STAFF,
      })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteCreditTransaction({ transactionId: 't1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
    await expect(
      updateSupplierInvoice({
        invoiceId: 'i1',
        supplierName: 'موزع',
        totalAmount: 1000,
        paidAmount: 500,
        profile: STAFF,
      })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteSupplierInvoice({ invoiceId: 'i1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
    await expect(
      updateExpense({ expenseId: 'e1', category: 'خبز', amount: 200, profile: STAFF })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteExpense({ expenseId: 'e1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
    await expect(
      updateLowStockItem({ itemId: 'l1', itemName: 'حليب', profile: STAFF })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteLowStockItem({ itemId: 'l1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
    await expect(
      updateShiftClosing({ shiftId: 's1', cashInDrawer: 5000, profile: STAFF })
    ).rejects.toThrow('هذا الإجراء متاح للمالك فقط');
    await expect(deleteShiftClosing({ shiftId: 's1', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );
  });

  it('atomically updates customer balance inside runTransaction when owner edits or deletes a transaction', async () => {
    const writes = { txUpdates: [], txDeletes: [], customerUpdates: [] };
    let balance = 3000;
    let txDoc = { customerId: 'cust-1', type: CREDIT_TX_TYPES.DEBT, amount: 1000 };

    mockRunTransaction.mockImplementation(async (_db, fn) => {
      const fakeTx = {
        get: async (ref) => {
          if (ref.__collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
            return { exists: () => true, data: () => ({ ...txDoc }) };
          }
          return { exists: () => true, data: () => ({ currentBalance: balance }) };
        },
        update: (ref, data) => {
          if (ref.__collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
            writes.txUpdates.push(data);
            txDoc = { ...txDoc, ...data };
          } else {
            writes.customerUpdates.push(data);
            balance = data.currentBalance;
          }
        },
        delete: (ref) => {
          writes.txDeletes.push(ref);
        },
      };
      return fn(fakeTx);
    });

    const editRes = await updateCreditTransaction({
      transactionId: 'tx-1',
      type: CREDIT_TX_TYPES.DEBT,
      amount: 1600,
      note: 'تصحيح المبلغ',
      profile: OWNER,
    });
    expect(editRes.nextBalance).toBe(3600);
    expect(balance).toBe(3600);

    const delRes = await deleteCreditTransaction({
      transactionId: 'tx-1',
      profile: OWNER,
    });
    expect(delRes.nextBalance).toBe(2000);
    expect(balance).toBe(2000);
    expect(writes.txDeletes).toHaveLength(1);
  });

  it('atomically updates supplier invoice remainingDebt and deletes linked receipt image', async () => {
    const deletedRefs = [];
    const updatedPayloads = [];

    mockRunTransaction.mockImplementation(async (_db, fn) => {
      const fakeTx = {
        get: async (ref) => {
          if (ref.__collection === COLLECTIONS.SUPPLIER_INVOICES) {
            return {
              exists: () => true,
              data: () => ({ supplierName: 'موزع الحليب', hasReceipt: true }),
            };
          }
          if (ref.__collection === COLLECTIONS.RECEIPT_IMAGES) {
            return { exists: () => true, data: () => ({ imageBase64: 'data:image/jpeg;base64,abc' }) };
          }
          return { exists: () => false };
        },
        update: (_ref, data) => updatedPayloads.push(data),
        delete: (ref) => deletedRefs.push(ref),
      };
      return fn(fakeTx);
    });

    const res = await updateSupplierInvoice({
      invoiceId: 'inv-1',
      supplierName: 'موزع الحليب',
      totalAmount: 15000,
      paidAmount: 9000,
      note: 'معدل',
      profile: OWNER,
    });
    expect(res.remainingDebt).toBe(6000);
    expect(updatedPayloads[0]).toEqual(
      expect.objectContaining({
        amount: 15000,
        totalAmount: 15000,
        paidAmount: 9000,
        remainingDebt: 6000,
        paid: false,
      })
    );

    await deleteSupplierInvoice({ invoiceId: 'inv-1', profile: OWNER });
    expect(deletedRefs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'inv-1', __collection: COLLECTIONS.SUPPLIER_INVOICES }),
        expect.objectContaining({ id: 'inv-1', __collection: COLLECTIONS.RECEIPT_IMAGES }),
      ])
    );
  });

  it('shows Edit & Delete buttons for owner ONLY and requires confirmation before delete across all 5 modules', async () => {
    const today = new Date();
    mockStore[COLLECTIONS.CUSTOMERS] = [
      { id: 'c1', fullName: 'كريم بن علي', phone: '0555112233', creditLimit: 5000, currentBalance: 1200, createdAt: today },
    ];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 't1', customerId: 'c1', customerName: 'كريم بن علي', type: CREDIT_TX_TYPES.DEBT, amount: 1200, createdAt: today },
    ];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', supplierName: 'موزع العصير', totalAmount: 10000, paidAmount: 4000, remainingDebt: 6000, createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 800, createdAt: today },
    ];
    mockStore[COLLECTIONS.LOW_STOCK] = [
      { id: 'l1', itemName: 'حليب كونديا', urgency: 'عاجل', resolved: false, createdAt: today },
    ];
    mockStore[COLLECTIONS.SHIFT_CLOSINGS] = [
      { id: 's1', cashInDrawer: 15000, createdBy: 'staff-1', createdByName: 'أحمد الموظف', createdAt: today },
    ];

    // Staff must NEVER see edit/delete controls anywhere
    const staffViews = render(
      <Providers>
        <>
          <CreditLedgerPage profileOverride={STAFF} />
          <SuppliersPage profileOverride={STAFF} />
          <ExpensesPage profileOverride={STAFF} />
          <LowStockPage profileOverride={STAFF} />
          <ShiftClosingPage profileOverride={STAFF} />
        </>
      </Providers>
    );
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
    staffViews.unmount();

    // Owner sees Edit & Delete on every module, and Delete opens confirmation dialog first
    render(
      <Providers>
        <>
          <CreditLedgerPage profileOverride={OWNER} />
          <SuppliersPage profileOverride={OWNER} />
          <ExpensesPage profileOverride={OWNER} />
          <LowStockPage profileOverride={OWNER} />
          <ShiftClosingPage profileOverride={OWNER} />
        </>
      </Providers>
    );

    expect(screen.getByRole('button', { name: 'تعديل الزبون كريم بن علي' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'حذف الزبون كريم بن علي' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل فاتورة موزع العصير' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل مصروف خبز' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل النقص حليب كونديا' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل إغلاق المناوبة' })).toBeInTheDocument();

    // Trigger delete confirmation dialog on expense
    fireEvent.click(screen.getByRole('button', { name: 'حذف مصروف خبز' }));
    expect(screen.getByText('تأكيد حذف المصروف')).toBeInTheDocument();
    expect(mockDeleteDoc).not.toHaveBeenCalled();

    // Confirm delete executes deleteDoc
    fireEvent.click(screen.getByRole('button', { name: 'حذف' }));
    await waitFor(() => {
      expect(mockDeleteDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'e1', __collection: COLLECTIONS.EXPENSES })
      );
    });
  });
});
