import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  isValidAlgerianPhone,
  toWhatsApp213,
  buildWhatsAppReminderUrl,
  getCreditLimitStatus,
  computeNextBalance,
  sumTotalCredits,
  sumTodaysPayments,
  isDueTodayOrOverdue,
  getLocalIsoDate,
} from '../features/credits/creditUtils';
import {
  buildNineAmScheduleDate,
  getReminderNotificationId,
  syncOwnerDueDateReminders,
} from '../services/localNotifications';
import { APP_CONFIG, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';
import { AddCustomerModal } from '../features/credits/AddCustomerModal';
import { TransactionModal } from '../features/credits/TransactionModal';
import { CustomerTransactionsSheet } from '../features/credits/CustomerTransactionsSheet';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 2 — Smart Credit Ledger (دفتر الكريدي)', () => {
  it('validates Algerian 10-digit phones (05/06/07) and converts to 213 WhatsApp format', () => {
    expect(isValidAlgerianPhone('0555123456')).toBe(true);
    expect(isValidAlgerianPhone('0661 23 45 67')).toBe(true);
    expect(isValidAlgerianPhone('0770-98-76-54')).toBe(true);

    expect(isValidAlgerianPhone('0211234567')).toBe(false);
    expect(isValidAlgerianPhone('055512345')).toBe(false);
    expect(isValidAlgerianPhone('05551234567')).toBe(false);

    expect(toWhatsApp213('0555 12 34 56')).toBe('213555123456');
  });

  it('builds a polite Arabic WhatsApp reminder URL with store name, debt in دج, and due date', () => {
    const url = buildWhatsAppReminderUrl({
      phone: '0661123456',
      fullName: 'كريم بن يوسف',
      currentBalance: 4500,
      nextDueDate: '2026-02-01',
      storeName: APP_CONFIG.APP_NAME,
    });

    expect(url.startsWith('https://wa.me/213661123456?text=')).toBe(true);
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    expect(decoded).toContain('سوبيرات فؤاد الواعر');
    expect(decoded).toContain('كريم بن يوسف');
    expect(decoded).toContain('دج');
    expect(decoded).toContain('2026-02-01');
  });

  it('computes credit limit severity badges (>=80% Amber warning, >=100% Red exceeded)', () => {
    expect(getCreditLimitStatus(2000, 5000)).toEqual({ level: 'safe', percent: 40 });
    expect(getCreditLimitStatus(4000, 5000)).toEqual({ level: 'warning', percent: 80 });
    expect(getCreditLimitStatus(5000, 5000)).toEqual({ level: 'exceeded', percent: 100 });
    expect(getCreditLimitStatus(6500, 5000)).toEqual({ level: 'exceeded', percent: 130 });
  });

  it('computes exact balance math, due-date checks, and daily summaries without drift', () => {
    expect(computeNextBalance(1200.5, CREDIT_TX_TYPES.DEBT, 350.25)).toBe(1550.75);
    expect(computeNextBalance(1550.75, CREDIT_TX_TYPES.PAYMENT, 550.75)).toBe(1000);

    const today = new Date(2026, 5, 15, 10, 0, 0);
    const todayIso = getLocalIsoDate(today);
    expect(isDueTodayOrOverdue(todayIso, 1500, today)).toBe(true);
    expect(isDueTodayOrOverdue('2026-06-14', 1500, today)).toBe(true);
    expect(isDueTodayOrOverdue('2026-06-16', 1500, today)).toBe(false);
    expect(isDueTodayOrOverdue(todayIso, 0, today)).toBe(false);

    expect(
      sumTotalCredits([{ currentBalance: 2500 }, { currentBalance: 1500 }, { currentBalance: -100 }])
    ).toBe(4000);

    expect(
      sumTodaysPayments(
        [
          { type: CREDIT_TX_TYPES.PAYMENT, amount: 1200, createdAt: today },
          { type: CREDIT_TX_TYPES.DEBT, amount: 900, createdAt: today },
          { type: CREDIT_TX_TYPES.PAYMENT, amount: 500, createdAt: new Date(2026, 5, 14) },
        ],
        today
      )
    ).toBe(1200);
  });

  it('falls back gracefully for localNotifications on web and builds 09:00 AM schedules', async () => {
    const result = await syncOwnerDueDateReminders([
      { id: 'c1', fullName: 'أمين', currentBalance: 3000, nextDueDate: '2027-01-15' },
    ]);
    expect(result).toEqual({ supported: false, scheduledCount: 0 });

    const scheduled = buildNineAmScheduleDate('2027-01-15');
    expect(scheduled.getHours()).toBe(9);
    expect(scheduled.getMinutes()).toBe(0);
    expect(getReminderNotificationId('c1')).toBeGreaterThanOrEqual(100000);
  });

  it('validates Algerian phone inside AddCustomerModal before saving', () => {
    render(
      <Providers>
        <AddCustomerModal
          open
          onClose={vi.fn()}
          profile={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF }}
          defaultCreditLimit={5000}
        />
      </Providers>
    );

    fireEvent.change(screen.getByLabelText(/الاسم الكامل/), {
      target: { value: 'يوسف الجزائري' },
    });
    fireEvent.change(screen.getByLabelText(/رقم الهاتف/), {
      target: { value: '0219988776' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ حساب الزبون' }));

    expect(screen.getByRole('alert')).toHaveTextContent('رقم الهاتف الجزائري غير صالح');
  });

  it('shows warning on limit overflow and blocks Staff when Strict Limit is enabled', () => {
    const customer = {
      id: 'c1',
      fullName: 'محمد',
      currentBalance: 4500,
      creditLimit: 5000,
      nextDueDate: '',
    };

    const { rerender } = render(
      <Providers>
        <TransactionModal
          open
          onClose={vi.fn()}
          customer={customer}
          initialType={CREDIT_TX_TYPES.DEBT}
          profile={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF }}
          strictLimit={false}
        />
      </Providers>
    );

    fireEvent.change(screen.getByLabelText(/المبلغ/), { target: { value: '1000' } });
    expect(screen.getByText(/تحذير: تجاوز سقف الكريدي/)).toBeInTheDocument();

    // Now enable Strict Limit for Staff -> submit button must be blocked/disabled
    rerender(
      <Providers>
        <TransactionModal
          open
          onClose={vi.fn()}
          customer={customer}
          initialType={CREDIT_TX_TYPES.DEBT}
          profile={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF }}
          strictLimit
        />
      </Providers>
    );

    expect(screen.getByText(/تم حظر التجاوز/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /تأكيد تسجيل الدين/ })).toBeDisabled();
  });

  it('renders Staff immutable transaction history with Request Correction and zero edit/delete buttons', () => {
    const customer = {
      id: 'c1',
      fullName: 'سعيد',
      phone: '0555123456',
      currentBalance: 2000,
      nextDueDate: '2026-07-01',
    };
    const transactions = [
      {
        id: 'tx1',
        customerId: 'c1',
        customerName: 'سعيد',
        type: CREDIT_TX_TYPES.DEBT,
        amount: 2000,
        note: 'مواد غذائية',
        staffName: 'أحمد',
        createdAt: new Date(2026, 5, 15),
      },
    ];

    render(
      <Providers>
        <CustomerTransactionsSheet
          open
          onClose={vi.fn()}
          customer={customer}
          transactions={transactions}
          profile={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF }}
        />
      </Providers>
    );

    expect(screen.getByRole('button', { name: 'طلب تصحيح' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();

    // Clicking Request Correction reveals reason input
    fireEvent.click(screen.getByRole('button', { name: 'طلب تصحيح' }));
    expect(screen.getByPlaceholderText(/اكتب سبب طلب التصحيح/)).toBeInTheDocument();
  });
});
