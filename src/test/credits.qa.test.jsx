import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { APP_CONFIG, COLLECTIONS, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';

// Mock Firebase config + Firestore to test real creditService.recordCreditTransaction & CreditLedgerPage E2E
const mockRunTransaction = vi.fn();
const mockAddDoc = vi.fn();
const mockSetDoc = vi.fn();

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
      return { id: 'tx-generated-1', __collection: args[0].__collection };
    }
    return { id: args[2] || 'doc-1', __collection: args[1] };
  },
  serverTimestamp: () => ({ __serverTimestamp: true }),
  runTransaction: (...args) => mockRunTransaction(...args),
  addDoc: (...args) => mockAddDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  onSnapshot: (_ref, onNext) => {
    onNext({ exists: () => false, data: () => ({}) });
    return () => {};
  },
}));

const mockCustomers = [];
const mockTransactions = [];

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => {
    if (collectionName === COLLECTIONS.CUSTOMERS) {
      return { items: mockCustomers, loading: false, error: '', retry: vi.fn() };
    }
    if (collectionName === COLLECTIONS.CREDIT_TRANSACTIONS) {
      return { items: mockTransactions, loading: false, error: '', retry: vi.fn() };
    }
    return { items: [], loading: false, error: '', retry: vi.fn() };
  },
}));

import { recordCreditTransaction, createCustomer, submitCorrectionRequest } from '../features/credits/creditService';
import { CreditLedgerPage } from '../features/credits/CreditLedgerPage';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';
import { getLocalIsoDate } from '../features/credits/creditUtils';
import { syncOwnerDueDateReminders } from '../services/localNotifications';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 2 Strict QA Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCustomers.length = 0;
    mockTransactions.length = 0;
  });

  it('creates customer with validated Algerian phone (05/06/07) and credit limit', async () => {
    mockAddDoc.mockResolvedValue({ id: 'cust-1' });
    const profile = { uid: 'staff-1', name: 'أحمد', role: ROLES.STAFF };

    await expect(
      createCustomer({
        fullName: 'رشيد',
        phone: '0215566778',
        creditLimit: 5000,
        profile,
      })
    ).rejects.toThrow('رقم الهاتف الجزائري غير صالح');

    const id = await createCustomer({
      fullName: 'رشيد بوعلام',
      phone: '0555 11 22 33',
      creditLimit: 5000,
      nextDueDate: '2026-12-31',
      notes: 'زبون دائم',
      profile,
    });

    expect(id).toBe('cust-1');
    expect(mockAddDoc).toHaveBeenCalledWith(
      { __collection: COLLECTIONS.CUSTOMERS },
      expect.objectContaining({
        fullName: 'رشيد بوعلام',
        phone: '0555112233',
        creditLimit: 5000,
        currentBalance: 0,
        createdBy: 'staff-1',
      })
    );
  });

  it('executes DEBT and partial PAYMENT atomically via runTransaction with exact balance math', async () => {
    const profile = { uid: 'staff-1', name: 'أحمد', role: ROLES.STAFF };
    let storedBalance = 0;
    const txWrites = [];
    const customerUpdates = [];

    mockRunTransaction.mockImplementation(async (_db, callback) => {
      const fakeTx = {
        get: async () => ({
          exists: () => true,
          data: () => ({
            fullName: 'رشيد بوعلام',
            currentBalance: storedBalance,
            creditLimit: 5000,
          }),
        }),
        set: (_ref, payload) => {
          txWrites.push(payload);
        },
        update: (_ref, payload) => {
          customerUpdates.push(payload);
          storedBalance = payload.currentBalance;
        },
      };
      return callback(fakeTx);
    });

    // 1. Add DEBT of 4200 دج
    const debtRes = await recordCreditTransaction({
      customerId: 'cust-1',
      type: CREDIT_TX_TYPES.DEBT,
      amount: 4200,
      dueDate: '2027-01-10',
      note: 'سلعة أسبوعية',
      profile,
    });

    expect(debtRes.nextBalance).toBe(4200);
    expect(storedBalance).toBe(4200);
    expect(txWrites[0]).toMatchObject({
      customerId: 'cust-1',
      type: CREDIT_TX_TYPES.DEBT,
      amount: 4200,
      staffId: 'staff-1',
      staffName: 'أحمد',
    });
    expect(customerUpdates[0]).toMatchObject({
      currentBalance: 4200,
      lastTransactionId: 'tx-generated-1',
      nextDueDate: '2027-01-10',
    });

    // 2. Partial PAYMENT of 1200 دج -> exact remaining balance 3000 دج
    const payRes = await recordCreditTransaction({
      customerId: 'cust-1',
      type: CREDIT_TX_TYPES.PAYMENT,
      amount: 1200,
      note: 'دفعة أولى',
      profile,
    });

    expect(payRes.nextBalance).toBe(3000);
    expect(storedBalance).toBe(3000);
    expect(txWrites[1]).toMatchObject({
      customerId: 'cust-1',
      type: CREDIT_TX_TYPES.PAYMENT,
      amount: 1200,
    });
  });

  it('renders CreditLedgerPage summary math, >=80%/100% badges, filters, WhatsApp 213 link, and Staff Request Correction only', async () => {
    const todayIso = getLocalIsoDate(new Date());
    mockCustomers.push(
      {
        id: 'c-amber',
        fullName: 'أمين (84%)',
        phone: '0661223344',
        creditLimit: 5000,
        currentBalance: 4200,
        nextDueDate: '2099-01-01',
      },
      {
        id: 'c-red',
        fullName: 'كريم (110%)',
        phone: '0770556677',
        creditLimit: 5000,
        currentBalance: 5500,
        nextDueDate: todayIso,
      }
    );

    mockTransactions.push(
      {
        id: 'tx-1',
        customerId: 'c-red',
        customerName: 'كريم (110%)',
        type: CREDIT_TX_TYPES.DEBT,
        amount: 6500,
        staffName: 'أحمد',
        createdAt: new Date(),
      },
      {
        id: 'tx-2',
        customerId: 'c-red',
        customerName: 'كريم (110%)',
        type: CREDIT_TX_TYPES.PAYMENT,
        amount: 1000,
        staffName: 'أحمد',
        createdAt: new Date(),
      }
    );

    mockAddDoc.mockResolvedValue({ id: 'corr-1' });

    render(
      <Providers>
        <CreditLedgerPage
          profileOverride={{ uid: 'staff-1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    // Summary header: total credits = 4200 + 5500 = 9700, today's payments = 1000
    const summary = screen.getByLabelText('ملخص دفتر الكريدي');
    expect(summary).toHaveTextContent('9');
    expect(summary).toHaveTextContent('700');
    expect(summary).toHaveTextContent('1');
    expect(summary).toHaveTextContent('000');

    // Limit badges (>=80% Amber and >=100% Red)
    expect(screen.getByText(/قريب من السقف \(84%\)/)).toBeInTheDocument();
    expect(screen.getByText(/فوق السقف \(110%\)/)).toBeInTheDocument();

    // Quick filter: فوق السقف -> shows only كريم (110%)
    fireEvent.click(screen.getByRole('button', { name: 'فوق السقف' }));
    expect(screen.getByText('كريم (110%)')).toBeInTheDocument();
    expect(screen.queryByText('أمين (84%)')).not.toBeInTheDocument();

    // Quick filter: موعد التسديد اليوم أو متأخر -> shows كريم
    fireEvent.click(screen.getByRole('button', { name: 'موعد التسديد اليوم أو متأخر' }));
    expect(screen.getByText('كريم (110%)')).toBeInTheDocument();

    // WhatsApp link check: https://wa.me/213770556677?text=...
    const waLink = screen.getByRole('link', { name: /تذكير واتساب/ });
    const href = waLink.getAttribute('href') || '';
    expect(href.startsWith('https://wa.me/213770556677?text=')).toBe(true);
    const decodedMsg = decodeURIComponent(href.split('?text=')[1]);
    expect(decodedMsg).toContain(APP_CONFIG.APP_NAME);
    expect(decodedMsg).toContain(APP_CONFIG.CURRENCY);

    // Open transaction history for كريم -> Staff sees ONLY "طلب تصحيح", ZERO edit/delete
    fireEvent.click(screen.getByRole('button', { name: /السجل/ }));
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();

    const correctionBtns = screen.getAllByRole('button', { name: 'طلب تصحيح' });
    expect(correctionBtns.length).toBe(2);

    // Submit a correction request
    fireEvent.click(correctionBtns[0]);
    fireEvent.change(screen.getByPlaceholderText(/اكتب سبب طلب التصحيح/), {
      target: { value: 'خطأ في المبلغ المسجل' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال للمالك' }));

    await waitFor(() => {
      expect(mockAddDoc).toHaveBeenCalledWith(
        { __collection: COLLECTIONS.CORRECTION_REQUESTS },
        expect.objectContaining({
          targetCollection: COLLECTIONS.CREDIT_TRANSACTIONS,
          targetDocId: 'tx-1',
          reason: 'خطأ في المبلغ المسجل',
          status: 'pending',
        })
      );
    });
  });

  it('handles localNotifications web fallback cleanly without throwing', async () => {
    const res = await syncOwnerDueDateReminders([
      { id: 'c-red', fullName: 'كريم', currentBalance: 5500, nextDueDate: '2027-01-15' },
    ]);
    expect(res).toEqual({ supported: false, scheduledCount: 0 });
  });
});
