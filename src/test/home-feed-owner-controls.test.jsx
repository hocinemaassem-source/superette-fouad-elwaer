import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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

import { buildActivityFeed } from '../features/dashboard/dashboardUtils';
import { deleteCreditTransaction, deleteCustomer } from '../features/credits/creditService';
import { deleteSupplierInvoicesByName } from '../features/operations/operationsService';
import { OwnerDashboardPage } from '../features/dashboard/OwnerDashboardPage';
import { CreditLedgerPage } from '../features/credits/CreditLedgerPage';
import { SuppliersPage } from '../features/operations/SuppliersPage';
import { ShiftClosingPage } from '../features/operations/ShiftClosingPage';
import { CustomerTransactionsSheet } from '../features/credits/CustomerTransactionsSheet';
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

describe('Home Feed Owner-Only Controls, Orphaned Records & Cascade Delete Consistency', () => {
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

  it('attaches docId, collection, customerId, and raw record to every activity feed entry', () => {
    const today = new Date();
    const feed = buildActivityFeed({
      transactions: [{ id: 't1', customerId: 'c1', customerName: 'أمين', type: CREDIT_TX_TYPES.PAYMENT, amount: 500, createdAt: today }],
      invoices: [{ id: 'i1', supplierName: 'موزع الحليب', totalAmount: 8000, paidAmount: 5000, remainingDebt: 3000, createdAt: today }],
      expenses: [{ id: 'e1', category: 'خبز', amount: 400, createdAt: today }],
      shiftClosings: [{ id: 's1', cashInDrawer: 12000, createdAt: today }],
    });

    expect(feed).toHaveLength(4);
    expect(feed.find((e) => e.id === 'tx-t1')).toMatchObject({
      docId: 't1',
      collection: COLLECTIONS.CREDIT_TRANSACTIONS,
      customerId: 'c1',
    });
    expect(feed.find((e) => e.id === 'inv-i1')).toMatchObject({
      docId: 'i1',
      collection: COLLECTIONS.SUPPLIER_INVOICES,
    });
    expect(feed.find((e) => e.id === 'exp-e1')).toMatchObject({
      docId: 'e1',
      collection: COLLECTIONS.EXPENSES,
    });
    expect(feed.find((e) => e.id === 'sh-s1')).toMatchObject({
      docId: 's1',
      collection: COLLECTIONS.SHIFT_CLOSINGS,
    });
  });

  it('shows Owner-Only Edit & Delete on every Home feed card and hides them strictly for staff', () => {
    const today = new Date();
    mockStore[COLLECTIONS.CUSTOMERS] = [
      { id: 'c1', fullName: 'كريم بن علي', currentBalance: 1200 },
    ];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 't1', customerId: 'c1', customerName: 'كريم بن علي', type: CREDIT_TX_TYPES.DEBT, amount: 1200, staffName: 'أحمد', createdAt: today },
      { id: 't2', customerId: 'deleted-cust', customerName: 'معصم', type: CREDIT_TX_TYPES.PAYMENT, amount: 1000, staffName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', supplierName: 'موزع العصير', totalAmount: 9000, paidAmount: 4000, remainingDebt: 5000, createdByName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 700, staffName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.SHIFT_CLOSINGS] = [
      { id: 's1', cashInDrawer: 15000, createdByName: 'أحمد', createdAt: today },
    ];

    const { rerender } = render(
      <Providers>
        <OwnerDashboardPage onNavigate={vi.fn()} profileOverride={STAFF} />
      </Providers>
    );
    const staffFeed = screen.getByLabelText('التقرير الفوري المرتب');
    expect(within(staffFeed).queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
    expect(within(staffFeed).queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();

    rerender(
      <Providers>
        <OwnerDashboardPage onNavigate={vi.fn()} profileOverride={OWNER} />
      </Providers>
    );
    const ownerFeed = screen.getByLabelText('التقرير الفوري المرتب');
    expect(within(ownerFeed).getByText('زبون محذوف')).toBeInTheDocument();
    expect(within(ownerFeed).getByRole('button', { name: 'تعديل كريدي جديد كريم بن علي' })).toBeInTheDocument();
    expect(within(ownerFeed).getByRole('button', { name: 'حذف تسديد كريدي معصم' })).toBeInTheDocument();
    expect(within(ownerFeed).getByRole('button', { name: 'تعديل فاتورة مورد موزع العصير' })).toBeInTheDocument();
    expect(within(ownerFeed).getByRole('button', { name: 'تعديل مصروف يومي خبز' })).toBeInTheDocument();
    expect(within(ownerFeed).getByRole('button', { name: 'تعديل إغلاق الكيسة إغلاق مناوبة' })).toBeInTheDocument();
  });

  it('deletes an orphaned Home feed transaction (e.g. "معصم") cleanly without throwing after confirmation', async () => {
    const today = new Date();
    const deletedRefs = [];

    mockRunTransaction.mockImplementation(async (_db, fn) => {
      const fakeTx = {
        get: async (ref) => {
          if (ref.__collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
            return {
              exists: () => true,
              data: () => ({ customerId: 'gone-cust', customerName: 'معصم', type: CREDIT_TX_TYPES.PAYMENT, amount: 1500 }),
            };
          }
          // Customer no longer exists
          return { exists: () => false, data: () => ({}) };
        },
        update: vi.fn(),
        delete: (ref) => deletedRefs.push(ref),
      };
      return fn(fakeTx);
    });

    // Also verify service directly
    const directRes = await deleteCreditTransaction({ transactionId: 'orphan-direct', profile: OWNER });
    expect(directRes.nextBalance).toBeNull();
    expect(deletedRefs).toHaveLength(1);
    deletedRefs.length = 0;

    mockStore[COLLECTIONS.CUSTOMERS] = [];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 'orphan-1', customerId: 'gone-cust', customerName: 'معصم', type: CREDIT_TX_TYPES.PAYMENT, amount: 1500, staffName: 'أحمد', createdAt: today },
    ];

    render(
      <Providers>
        <OwnerDashboardPage onNavigate={vi.fn()} profileOverride={OWNER} />
      </Providers>
    );

    fireEvent.click(screen.getByRole('button', { name: 'حذف تسديد كريدي معصم' }));
    expect(screen.getByText('تأكيد حذف العملية')).toBeInTheDocument();
    expect(screen.getByText(/حساب الزبون غير موجود \(محذوف مسبقاً\)/)).toBeInTheDocument();
    expect(deletedRefs).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'حذف' }));
    await waitFor(() => {
      expect(deletedRefs).toEqual([
        expect.objectContaining({ id: 'orphan-1', __collection: COLLECTIONS.CREDIT_TRANSACTIONS }),
      ]);
    });
  });

  it('edits credit, supplier invoice, expense, and shift closing from the Home feed modal', async () => {
    const today = new Date();
    const txUpdates = [];
    const invUpdates = [];
    const shiftUpdates = [];

    mockRunTransaction.mockImplementation(async (_db, fn) => {
      const fakeTx = {
        get: async (ref) => {
          if (ref.__collection === COLLECTIONS.CREDIT_TRANSACTIONS) {
            return { exists: () => true, data: () => ({ customerId: 'c1', type: CREDIT_TX_TYPES.DEBT, amount: 1000 }) };
          }
          if (ref.__collection === COLLECTIONS.CUSTOMERS) {
            return { exists: () => true, data: () => ({ currentBalance: 2000 }) };
          }
          if (ref.__collection === COLLECTIONS.SUPPLIER_INVOICES) {
            return { exists: () => true, data: () => ({ supplierName: 'موزع العصير', hasReceipt: false }) };
          }
          if (ref.__collection === COLLECTIONS.SHIFT_CLOSINGS) {
            return { exists: () => true, data: () => ({ cashInDrawer: 10000, todaysCreditPayments: 500, todaysSupplierPaid: 0, todaysExpenses: 200 }) };
          }
          return { exists: () => false };
        },
        update: (ref, data) => {
          if (ref.__collection === COLLECTIONS.CREDIT_TRANSACTIONS) txUpdates.push(data);
          if (ref.__collection === COLLECTIONS.SUPPLIER_INVOICES) invUpdates.push(data);
          if (ref.__collection === COLLECTIONS.SHIFT_CLOSINGS) shiftUpdates.push(data);
        },
        delete: vi.fn(),
      };
      return fn(fakeTx);
    });

    mockStore[COLLECTIONS.CUSTOMERS] = [{ id: 'c1', fullName: 'كريم', currentBalance: 2000 }];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 't1', customerId: 'c1', customerName: 'كريم', type: CREDIT_TX_TYPES.DEBT, amount: 1000, note: 'قديم', staffName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', supplierName: 'موزع العصير', totalAmount: 9000, paidAmount: 4000, remainingDebt: 5000, createdByName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 700, staffName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.SHIFT_CLOSINGS] = [
      { id: 's1', cashInDrawer: 10000, createdByName: 'أحمد', createdAt: today },
    ];

    render(
      <Providers>
        <OwnerDashboardPage onNavigate={vi.fn()} profileOverride={OWNER} />
      </Providers>
    );

    // 1. Edit credit transaction
    fireEvent.click(screen.getByRole('button', { name: 'تعديل كريدي جديد كريم' }));
    fireEvent.change(screen.getByLabelText(/المبلغ \(دج\)/), { target: { value: '1400' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التعديلات' }));
    await waitFor(() => {
      expect(txUpdates[0]).toEqual(expect.objectContaining({ amount: 1400 }));
    });

    // 2. Edit supplier invoice
    fireEvent.click(screen.getByRole('button', { name: 'تعديل فاتورة مورد موزع العصير' }));
    fireEvent.change(screen.getByLabelText(/المدفوع \(دج\)/), { target: { value: '6000' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التعديلات' }));
    await waitFor(() => {
      expect(invUpdates[0]).toEqual(
        expect.objectContaining({ totalAmount: 9000, paidAmount: 6000, remainingDebt: 3000 })
      );
    });

    // 3. Edit expense
    fireEvent.click(screen.getByRole('button', { name: 'تعديل مصروف يومي خبز' }));
    fireEvent.change(screen.getByLabelText(/المبلغ \(دج\)/), { target: { value: '950' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التعديلات' }));
    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'e1', __collection: COLLECTIONS.EXPENSES }),
        expect.objectContaining({ amount: 950, category: 'خبز' })
      );
    });

    // 4. Edit shift closing
    fireEvent.click(screen.getByRole('button', { name: 'تعديل إغلاق الكيسة إغلاق مناوبة' }));
    fireEvent.change(screen.getByLabelText(/النقد المعدود في الدرج/), { target: { value: '12500' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ التعديلات' }));
    await waitFor(() => {
      expect(shiftUpdates[0]).toEqual(
        expect.objectContaining({ cashInDrawer: 12500, cashCounted: 12500, netShiftBalance: 12800 })
      );
    });
  });

  it('cascade-deletes customerId-linked and legacy orphaned customerName transactions without touching other customers', async () => {
    const byIdDocs = [
      { id: 'tx-1', ref: { id: 'tx-1', __collection: COLLECTIONS.CREDIT_TRANSACTIONS }, data: () => ({ customerId: 'cust-a' }) },
    ];
    const byNameDocs = [
      { id: 'tx-1', ref: { id: 'tx-1', __collection: COLLECTIONS.CREDIT_TRANSACTIONS }, data: () => ({ customerId: 'cust-a', customerName: 'معصم' }) },
      { id: 'tx-legacy', ref: { id: 'tx-legacy', __collection: COLLECTIONS.CREDIT_TRANSACTIONS }, data: () => ({ customerName: 'معصم' }) },
      { id: 'tx-other', ref: { id: 'tx-other', __collection: COLLECTIONS.CREDIT_TRANSACTIONS }, data: () => ({ customerId: 'cust-b', customerName: 'معصم' }) },
    ];

    mockGetDocs
      .mockResolvedValueOnce({ docs: byIdDocs })
      .mockResolvedValueOnce({ docs: byNameDocs });

    const res = await deleteCustomer({ customerId: 'cust-a', customerName: 'معصم', profile: OWNER });
    expect(res.deletedTransactionsCount).toBe(2);
    expect(mockBatchDelete).toHaveBeenCalledTimes(3); // tx-1 + tx-legacy + cust-a
    expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'tx-1' }));
    expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'tx-legacy' }));
    expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'cust-a', __collection: COLLECTIONS.CUSTOMERS }));
    expect(mockBatchDelete).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'tx-other' }));
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });

  it('cascade-deletes all supplier invoices and receipt images via batched write and guards UI for owner only', async () => {
    await expect(deleteSupplierInvoicesByName({ supplierName: 'موزع الحليب', profile: STAFF })).rejects.toThrow(
      'هذا الإجراء متاح للمالك فقط'
    );

    mockGetDocs.mockResolvedValueOnce({
      docs: [
        { id: 'inv-1', ref: { id: 'inv-1', __collection: COLLECTIONS.SUPPLIER_INVOICES }, data: () => ({ supplierName: 'موزع الحليب', hasReceipt: true }) },
        { id: 'inv-2', ref: { id: 'inv-2', __collection: COLLECTIONS.SUPPLIER_INVOICES }, data: () => ({ supplierName: 'موزع الحليب', receiptImageId: 'rec-2' }) },
      ],
    });

    const today = new Date();
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'inv-1', supplierName: 'موزع الحليب', totalAmount: 5000, paidAmount: 2000, remainingDebt: 3000, hasReceipt: true, createdAt: today },
      { id: 'inv-2', supplierName: 'موزع الحليب', totalAmount: 3000, paidAmount: 1000, remainingDebt: 2000, receiptImageId: 'rec-2', createdAt: today },
    ];

    const { rerender } = render(
      <Providers>
        <SuppliersPage profileOverride={STAFF} />
      </Providers>
    );
    expect(screen.queryByRole('button', { name: /حذف كل فواتير المورد/ })).not.toBeInTheDocument();

    rerender(
      <Providers>
        <SuppliersPage profileOverride={OWNER} />
      </Providers>
    );
    const deleteAllBtns = screen.getAllByRole('button', { name: 'حذف كل فواتير المورد موزع الحليب' });
    fireEvent.click(deleteAllBtns[0]);
    expect(screen.getByText('تأكيد حذف جميع فواتير المورد')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'حذف الكل' }));

    await waitFor(() => {
      expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'inv-1', __collection: COLLECTIONS.SUPPLIER_INVOICES }));
      expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'inv-1', __collection: COLLECTIONS.RECEIPT_IMAGES }));
      expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'inv-2', __collection: COLLECTIONS.SUPPLIER_INVOICES }));
      expect(mockBatchDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec-2', __collection: COLLECTIONS.RECEIPT_IMAGES }));
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });
  });

  it('shows owner-only Edit & Delete on individual items in CustomerTransactionsSheet and drops Debts/Cashbox KPIs to 0 دج when deleted', () => {
    const today = new Date();
    const customer = { id: 'c1', fullName: 'كريم بن علي', phone: '0555112233', currentBalance: 500 };
    const txs = [
      { id: 't1', customerId: 'c1', customerName: 'كريم بن علي', type: CREDIT_TX_TYPES.PAYMENT, amount: 1500, createdAt: today },
      { id: 't2', customerId: 'c1', customerName: 'كريم بن علي', type: CREDIT_TX_TYPES.DEBT, amount: 2000, createdAt: today },
    ];

    const sheetRender = render(
      <Providers>
        <CustomerTransactionsSheet open customer={customer} transactions={txs} profile={STAFF} onClose={vi.fn()} />
      </Providers>
    );
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();

    sheetRender.rerender(
      <Providers>
        <CustomerTransactionsSheet open customer={customer} transactions={txs} profile={OWNER} onClose={vi.fn()} />
      </Providers>
    );
    expect(screen.getByRole('button', { name: 'تعديل عملية التسديد' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'حذف عملية التسديد' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل عملية الدين' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'حذف عملية الدين' })).toBeInTheDocument();
    sheetRender.unmount();

    // Populated Cashbox & Debts KPIs -> after deleting all docs, drop immediately to 0 دج
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 'p1', customerId: 'c1', customerName: 'كريم', type: CREDIT_TX_TYPES.PAYMENT, amount: 2000, createdAt: today },
    ];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', supplierName: 'موزع', totalAmount: 5000, paidAmount: 1000, remainingDebt: 4000, createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 300, createdAt: today },
    ];

    const views = render(
      <Providers>
        <>
          <CreditLedgerPage profileOverride={OWNER} />
          <ShiftClosingPage profileOverride={OWNER} />
        </>
      </Providers>
    );

    expect(screen.getByLabelText('ملخص الكيسة اليومي التلقائي')).toHaveTextContent('700');

    // Simulate Firestore live snapshot after deletion
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [];
    mockStore[COLLECTIONS.EXPENSES] = [];

    views.rerender(
      <Providers>
        <>
          <CreditLedgerPage profileOverride={OWNER} />
          <ShiftClosingPage profileOverride={OWNER} />
        </>
      </Providers>
    );

    const debtsSummary = screen.getByLabelText('ملخص دفتر الكريدي');
    expect(debtsSummary).toHaveTextContent('التسديدات المحصّلة اليوم');
    expect(debtsSummary).toHaveTextContent(/0\s*دج/);

    const cashSummary = screen.getByLabelText('ملخص الكيسة اليومي التلقائي');
    const cards = Array.from(cashSummary.children);
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card).toHaveTextContent(/0\s*دج/);
    }
  });
});
