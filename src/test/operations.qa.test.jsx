import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { COLLECTIONS, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';

const mockSetDoc = vi.fn();
const mockAddDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockGetDoc = vi.fn();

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
      return { id: 'inv-qa-1', __collection: args[0].__collection };
    }
    return { id: args[2] || 'doc-qa-1', __collection: args[1] };
  },
  serverTimestamp: () => ({ __serverTimestamp: true }),
  setDoc: (...args) => mockSetDoc(...args),
  addDoc: (...args) => mockAddDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  getDoc: (...args) => mockGetDoc(...args),
  onSnapshot: (_ref, onNext) => {
    onNext({ exists: () => false, data: () => ({}) });
    return () => {};
  },
}));

const mockStore = {
  [COLLECTIONS.SUPPLIER_INVOICES]: [],
  [COLLECTIONS.EXPENSES]: [],
  [COLLECTIONS.LOW_STOCK]: [],
  [COLLECTIONS.SHIFT_CLOSINGS]: [],
  [COLLECTIONS.CREDIT_TRANSACTIONS]: [],
};

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => ({
    items: mockStore[collectionName] || [],
    loading: false,
    error: '',
    retry: vi.fn(),
  }),
}));

import { SuppliersPage } from '../features/operations/SuppliersPage';
import { ExpensesPage } from '../features/operations/ExpensesPage';
import { LowStockPage } from '../features/operations/LowStockPage';
import { ShiftClosingPage } from '../features/operations/ShiftClosingPage';
import { createSupplierInvoice } from '../features/operations/operationsService';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 3 Strict QA Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockStore).forEach((k) => {
      mockStore[k] = [];
    });
    mockSetDoc.mockResolvedValue(undefined);
    mockAddDoc.mockResolvedValue({ id: 'new-doc-1' });
    mockUpdateDoc.mockResolvedValue(undefined);
    // Simulate failing settings lookup / network so we prove non-blocking notifier & backup
    mockGetDoc.mockRejectedValue(new Error('Simulated network failure'));
  });

  it('SuppliersPage auto-calculates remainingDebt, saves invoice + <120KB receipt without crashing even when notifier/webhook fail', async () => {
    const today = new Date();
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      {
        id: 'inv-old',
        supplierName: 'موزع المشروبات',
        totalAmount: 20000,
        paidAmount: 14000,
        remainingDebt: 6000,
        hasReceipt: true,
        createdAt: today,
      },
    ];

    render(
      <Providers>
        <SuppliersPage
          profileOverride={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    // Top summaries
    const summary = screen.getByLabelText('ملخص الموردين');
    expect(summary).toHaveTextContent('20');
    expect(summary).toHaveTextContent('000');
    expect(summary).toHaveTextContent('6');

    // Open form and check auto-calculated remainingDebt: 18500 - 10000 = 8500
    fireEvent.click(screen.getByRole('button', { name: 'فاتورة جديدة' }));
    fireEvent.change(screen.getByLabelText(/اسم المورد/), { target: { value: 'موزع الحليب' } });
    fireEvent.change(screen.getByLabelText(/المبلغ الإجمالي/), { target: { value: '18500' } });
    fireEvent.change(screen.getByLabelText(/المدفوع نقداً/), { target: { value: '10000' } });

    expect(screen.getByText(/كريدي المورد المتبقي/)).toBeInTheDocument();
    expect(screen.getByText(/8\s?500/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'حفظ فاتورة المورد' }));

    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'inv-qa-1', __collection: COLLECTIONS.SUPPLIER_INVOICES }),
        expect.objectContaining({
          supplierName: 'موزع الحليب',
          totalAmount: 18500,
          paidAmount: 10000,
          remainingDebt: 8500,
          paid: false,
        })
      );
    });

    // Also test saving a compressed (<120KB) receipt into receipt_images/{invoiceId}
    const sampleCompressedReceipt = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
    const res = await createSupplierInvoice({
      supplierName: 'موزع الزيت',
      totalAmount: 10000,
      paidAmount: 10000,
      receiptBase64: sampleCompressedReceipt,
      profile: { uid: 's1', name: 'أحمد', role: ROLES.STAFF },
    });
    expect(res.remainingDebt).toBe(0);
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'inv-qa-1', __collection: COLLECTIONS.RECEIPT_IMAGES }),
      expect.objectContaining({
        invoiceId: 'inv-qa-1',
        imageBase64: sampleCompressedReceipt,
      })
    );

    // Zero edit/delete buttons for staff on saved invoices
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
  });

  it('ExpensesPage sums today expenses accurately and submits new expense cleanly', async () => {
    const today = new Date();
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 1500, createdAt: today },
      { id: 'e2', category: 'حليب', amount: 2500, createdAt: today },
    ];

    render(
      <Providers>
        <ExpensesPage
          profileOverride={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    const summary = screen.getByLabelText('ملخص مصاريف اليوم');
    expect(summary).toHaveTextContent('4');
    expect(summary).toHaveTextContent('000');

    fireEvent.click(screen.getByRole('button', { name: 'كهرباء' }));
    fireEvent.change(screen.getByLabelText(/المبلغ/), { target: { value: '3200' } });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ المصروف' }));

    await waitFor(() => {
      expect(mockAddDoc).toHaveBeenCalledWith(
        { __collection: COLLECTIONS.EXPENSES },
        expect.objectContaining({
          category: 'كهرباء',
          amount: 3200,
          staffName: 'أحمد',
        })
      );
    });
  });

  it('LowStockPage lets Staff flag items without delete/purchase buttons and lets Owner mark تم الشراء', async () => {
    mockStore[COLLECTIONS.LOW_STOCK] = [
      {
        id: 'ls-1',
        itemName: 'حليب كونديا 1 لتر',
        urgency: 'عاجل',
        resolved: false,
        createdByName: 'أحمد',
      },
    ];

    // Staff view: NO "تم الشراء" or delete button
    const { rerender } = render(
      <Providers>
        <LowStockPage
          profileOverride={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    expect(screen.queryByRole('button', { name: 'تم الشراء' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/اسم السلعة الناقصة/), {
      target: { value: 'زيت إيليو 5 لتر' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'عادي' }));
    fireEvent.click(screen.getByRole('button', { name: 'إبلاغ عن نقص السلعة' }));

    await waitFor(() => {
      expect(mockAddDoc).toHaveBeenCalledWith(
        { __collection: COLLECTIONS.LOW_STOCK },
        expect.objectContaining({
          itemName: 'زيت إيليو 5 لتر',
          urgency: 'عادي',
          resolved: false,
        })
      );
    });

    // Owner view: sees "تم الشراء" and clicking it updates resolved: true
    rerender(
      <Providers>
        <LowStockPage
          profileOverride={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    fireEvent.click(screen.getByRole('button', { name: 'تم الشراء' }));
    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ls-1', __collection: COLLECTIONS.LOW_STOCK }),
        expect.objectContaining({ resolved: true })
      );
    });
  });

  it('ShiftClosingPage computes net shift math accurately, uses updated label, and restricts history to own closings for staff', async () => {
    const today = new Date();
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 't1', type: CREDIT_TX_TYPES.PAYMENT, amount: 8000, createdAt: today },
    ];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', totalAmount: 15000, paidAmount: 12000, remainingDebt: 3000, createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 3000, createdAt: today },
    ];
    mockStore[COLLECTIONS.SHIFT_CLOSINGS] = [
      { id: 'sc-1', createdBy: 's1', createdByName: 'أحمد', cashInDrawer: 40000, netShiftBalance: 35000, createdAt: today },
      { id: 'sc-2', createdBy: 's2', createdByName: 'كريم السري', cashInDrawer: 90000, netShiftBalance: 88000, createdAt: today },
    ];

    const { rerender } = render(
      <Providers>
        <ShiftClosingPage
          profileOverride={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    // Privacy lock: staff s1 sees only own closing (أحمد) and NOT s2 (كريم السري)
    expect(screen.getByText(/أحمد/)).toBeInTheDocument();
    expect(screen.queryByText(/كريم السري/)).not.toBeInTheDocument();

    // Renamed label
    expect(screen.getByText('حركة الكريدي والمصاريف اليوم')).toBeInTheDocument();

    // Enter 50,000 دج in drawer -> Net = 50000 + 8000 - 12000 - 3000 = 43,000 دج
    fireEvent.change(screen.getByLabelText(/النقد المعدود في الدرج/), {
      target: { value: '50000' },
    });

    const summary = screen.getByLabelText('ملخص الكيسة اليومي التلقائي');
    expect(summary).toHaveTextContent('43');
    expect(summary).toHaveTextContent('000');

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد إغلاق المناوبة' }));

    // Must open Confirmation Modal before writing to Firestore
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(mockAddDoc).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }));

    await waitFor(() => {
      expect(mockAddDoc).toHaveBeenCalledWith(
        { __collection: COLLECTIONS.SHIFT_CLOSINGS },
        expect.objectContaining({
          cashInDrawer: 50000,
          todaysCreditPayments: 8000,
          todaysSupplierPaid: 12000,
          todaysExpenses: 3000,
          netShiftBalance: 43000,
        })
      );
    });

    // Owner sees ALL staff closings
    rerender(
      <Providers>
        <ShiftClosingPage
          profileOverride={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );
    expect(screen.getByText(/أحمد/)).toBeInTheDocument();
    expect(screen.getByText(/كريم السري/)).toBeInTheDocument();
  });

  it('verifies docs/google-sheets-backup.gs exists and handles all 4 Arabic tabs cleanly', () => {
    const scriptPath = path.resolve(process.cwd(), 'docs/google-sheets-backup.gs');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const content = fs.readFileSync(scriptPath, 'utf8');
    expect(content).toContain('function doPost(e)');
    expect(content).toContain('الكريدي');
    expect(content).toContain('الموردين');
    expect(content).toContain('المصاريف');
    expect(content).toContain('إغلاق_الكيسة');
  });
});
