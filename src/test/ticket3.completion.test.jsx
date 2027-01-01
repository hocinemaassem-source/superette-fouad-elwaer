import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { COLLECTIONS, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { ToastProvider } from '../components/ui/ToastContext';
import {
  buildAttribution,
  getRecordAuthorName,
  getRecordAuthorUid,
  matchesDateRange,
} from '../utils/listFilters';

const mockStore = {
  [COLLECTIONS.CUSTOMERS]: [],
  [COLLECTIONS.CREDIT_TRANSACTIONS]: [],
  [COLLECTIONS.EXPENSES]: [],
  [COLLECTIONS.SUPPLIER_INVOICES]: [],
};

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => ({
    items: mockStore[collectionName] || [],
    loading: false,
    error: '',
    retry: vi.fn(),
  }),
}));

vi.mock('../firebase/config', () => ({
  db: null,
  auth: null,
  isFirebaseConfigured: false,
}));

vi.mock('../services/localNotifications', () => ({
  syncOwnerDueDateReminders: vi.fn().mockResolvedValue({ supported: false, scheduledCount: 0 }),
}));

import { CreditLedgerPage } from '../features/credits/CreditLedgerPage';
import { CustomerTransactionsSheet } from '../features/credits/CustomerTransactionsSheet';
import { ExpensesPage } from '../features/operations/ExpensesPage';
import { SuppliersPage } from '../features/operations/SuppliersPage';

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>{children}</BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 3 — Smart Search, Date Filters, Staff Attribution & APK Hardening', () => {
  beforeEach(() => {
    mockStore[COLLECTIONS.CUSTOMERS] = [];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [];
    mockStore[COLLECTIONS.EXPENSES] = [];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [];
  });

  it('matchesDateRange filters today, this week (7 days), and all accurately including Firestore timestamps', () => {
    const ref = new Date(2026, 6, 15, 14, 0, 0);
    const sameDay = { toDate: () => new Date(2026, 6, 15, 8, 30, 0) };
    const fiveDaysAgo = new Date(2026, 6, 10, 12, 0, 0);
    const eightDaysAgo = new Date(2026, 6, 7, 12, 0, 0);

    expect(matchesDateRange(sameDay, 'today', ref)).toBe(true);
    expect(matchesDateRange(fiveDaysAgo, 'today', ref)).toBe(false);

    expect(matchesDateRange(sameDay, 'week', ref)).toBe(true);
    expect(matchesDateRange(fiveDaysAgo, 'week', ref)).toBe(true);
    expect(matchesDateRange(eightDaysAgo, 'week', ref)).toBe(false);

    expect(matchesDateRange(eightDaysAgo, 'all', ref)).toBe(true);
    expect(matchesDateRange(null, 'all', ref)).toBe(true);
    expect(matchesDateRange(null, 'today', ref)).toBe(false);
    expect(matchesDateRange(null, 'week', ref)).toBe(false);
  });

  it('buildAttribution emits Firestore-rules-compatible keys without undeclared createdByUid', () => {
    const attr = buildAttribution({ uid: 'staff-uid-1', name: 'العامل 1' });
    expect(attr).toEqual({
      createdBy: 'staff-uid-1',
      createdByName: 'العامل 1',
    });
    expect('createdByUid' in attr).toBe(false);

    expect(getRecordAuthorUid(attr)).toBe('staff-uid-1');
    expect(getRecordAuthorUid({ createdByUid: 'explicit-uid' })).toBe('explicit-uid');
    expect(getRecordAuthorUid({ staffId: 'legacy-uid' })).toBe('legacy-uid');
    expect(getRecordAuthorName(attr)).toBe('العامل 1');
    expect(getRecordAuthorName({ staffName: 'أحمد' })).toBe('أحمد');
  });

  it('CreditLedgerPage supports date filter pills, search reset, and Owner-only attribution badges', () => {
    const now = new Date();
    const threeDaysAgo = new Date(now);
    threeDaysAgo.setDate(now.getDate() - 3);
    const twentyDaysAgo = new Date(now);
    twentyDaysAgo.setDate(now.getDate() - 20);

    mockStore[COLLECTIONS.CUSTOMERS] = [
      {
        id: 'c-today',
        fullName: 'رضا اليوم',
        phone: '0551112233',
        creditLimit: 10000,
        currentBalance: 1500,
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: twentyDaysAgo, // Old customer, but has a tx today!
      },
      {
        id: 'c-week',
        fullName: 'كمال الأسبوع',
        phone: '0662223344',
        creditLimit: 10000,
        currentBalance: 2000,
        createdBy: 's2',
        createdByName: 'العامل 2',
        createdAt: threeDaysAgo,
      },
      {
        id: 'c-old',
        fullName: 'نور الدين القديم',
        phone: '0773334455',
        creditLimit: 10000,
        currentBalance: 500,
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: twentyDaysAgo,
      },
    ];

    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      {
        id: 'tx-today',
        customerId: 'c-today',
        customerName: 'رضا اليوم',
        type: CREDIT_TX_TYPES.DEBT,
        amount: 1500,
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: now,
      },
    ];

    const { rerender } = render(
      <Providers>
        <CreditLedgerPage
          profileOverride={{ uid: 'owner-1', name: 'المالك', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    // Owner sees subtle attribution badges
    expect(screen.getAllByText('بواسطة: العامل 1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('بواسطة: العامل 2')).toBeInTheDocument();

    // Filter by "اليوم" -> only customer with today's activity
    const dateGroup = screen.getByRole('group', { name: 'تصفية حسب التاريخ' });
    fireEvent.click(within(dateGroup).getByRole('button', { name: 'اليوم' }));
    expect(screen.getByText('رضا اليوم')).toBeInTheDocument();
    expect(screen.queryByText('كمال الأسبوع')).not.toBeInTheDocument();
    expect(screen.queryByText('نور الدين القديم')).not.toBeInTheDocument();

    // Filter by "هذا الأسبوع" -> today + 3 days ago
    fireEvent.click(within(dateGroup).getByRole('button', { name: 'هذا الأسبوع' }));
    expect(screen.getByText('رضا اليوم')).toBeInTheDocument();
    expect(screen.getByText('كمال الأسبوع')).toBeInTheDocument();
    expect(screen.queryByText('نور الدين القديم')).not.toBeInTheDocument();

    // Filter by "الكل" and test smart search + clear button
    fireEvent.click(within(dateGroup).getByRole('button', { name: 'الكل' }));
    const searchInput = screen.getByLabelText('بحث في دفتر الكريدي');
    fireEvent.change(searchInput, { target: { value: 'نور الدين' } });
    expect(screen.getByText('نور الدين القديم')).toBeInTheDocument();
    expect(screen.queryByText('رضا اليوم')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'مسح البحث' }));
    expect(screen.getByText('رضا اليوم')).toBeInTheDocument();

    // Staff view MUST NOT display Owner-only attribution badges
    rerender(
      <Providers>
        <CreditLedgerPage
          profileOverride={{ uid: 's1', name: 'العامل 1', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );
    expect(screen.queryByTestId('staff-attribution-badge')).not.toBeInTheDocument();
  });

  it('CustomerTransactionsSheet shows attribution badge ONLY for owner', () => {
    const customer = {
      id: 'c1',
      fullName: 'زبون اختبار',
      phone: '0550112233',
      currentBalance: 1000,
    };
    const txs = [
      {
        id: 't1',
        customerId: 'c1',
        type: CREDIT_TX_TYPES.PAYMENT,
        amount: 1000,
        note: 'دفعة',
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: new Date(),
      },
    ];

    const { rerender } = render(
      <Providers>
        <CustomerTransactionsSheet
          open
          onClose={vi.fn()}
          customer={customer}
          transactions={txs}
          profile={{ uid: 'owner-1', name: 'المالك', role: ROLES.OWNER }}
        />
      </Providers>
    );
    expect(screen.getByText('بواسطة: العامل 1')).toBeInTheDocument();

    rerender(
      <Providers>
        <CustomerTransactionsSheet
          open
          onClose={vi.fn()}
          customer={customer}
          transactions={txs}
          profile={{ uid: 's1', name: 'العامل 1', role: ROLES.STAFF }}
        />
      </Providers>
    );
    expect(screen.queryByTestId('staff-attribution-badge')).not.toBeInTheDocument();
  });

  it('ExpensesPage supports smart search, date filter pills, empty reset, and Owner-only badge', () => {
    const now = new Date();
    const fourDaysAgo = new Date(now);
    fourDaysAgo.setDate(now.getDate() - 4);
    const fifteenDaysAgo = new Date(now);
    fifteenDaysAgo.setDate(now.getDate() - 15);

    mockStore[COLLECTIONS.EXPENSES] = [
      {
        id: 'e-today',
        category: 'خبز',
        amount: 1200,
        note: 'خبز الصباح',
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: now,
      },
      {
        id: 'e-week',
        category: 'نقل',
        amount: 2500,
        note: '',
        createdBy: 's2',
        createdByName: 'العامل 2',
        createdAt: fourDaysAgo,
      },
      {
        id: 'e-old',
        category: 'كهرباء',
        amount: 5000,
        note: 'فاتورة قديمة',
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: fifteenDaysAgo,
      },
    ];

    const { rerender } = render(
      <Providers>
        <ExpensesPage
          profileOverride={{ uid: 'owner-1', name: 'المالك', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    expect(screen.getAllByText('بواسطة: العامل 1').length).toBe(2);
    expect(screen.getByText('بواسطة: العامل 2')).toBeInTheDocument();

    const dateGroup = screen.getByRole('group', { name: 'تصفية حسب التاريخ' });
    fireEvent.click(within(dateGroup).getByRole('button', { name: 'اليوم' }));
    expect(screen.getByText('خبز الصباح')).toBeInTheDocument();
    expect(screen.queryByText('فاتورة قديمة')).not.toBeInTheDocument();

    fireEvent.click(within(dateGroup).getByRole('button', { name: 'هذا الأسبوع' }));
    expect(screen.getByText('خبز الصباح')).toBeInTheDocument();
    expect(screen.getByText('بواسطة: العامل 2')).toBeInTheDocument();
    expect(screen.queryByText('فاتورة قديمة')).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText('بحث في قائمة المصاريف');
    fireEvent.change(searchInput, { target: { value: 'غير موجود' } });
    expect(screen.getByText('لا توجد مصاريف مطابقة للبحث')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة ضبط التصفية' }));
    expect(screen.getByText('فاتورة قديمة')).toBeInTheDocument();

    // Staff must NOT see attribution badges (even when note is empty!)
    rerender(
      <Providers>
        <ExpensesPage
          profileOverride={{ uid: 's1', name: 'العامل 1', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );
    expect(screen.queryByTestId('staff-attribution-badge')).not.toBeInTheDocument();
    expect(screen.queryByText('العامل 2')).not.toBeInTheDocument();
  });

  it('SuppliersPage supports smart search, date filter pills, and Owner-only badge', () => {
    const now = new Date();
    const threeDaysAgo = new Date(now);
    threeDaysAgo.setDate(now.getDate() - 3);
    const twentyDaysAgo = new Date(now);
    twentyDaysAgo.setDate(now.getDate() - 20);

    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      {
        id: 'i-today',
        supplierName: 'موزع الحليب',
        totalAmount: 15000,
        paidAmount: 10000,
        remainingDebt: 5000,
        createdBy: 's1',
        createdByName: 'العامل 1',
        createdAt: now,
      },
      {
        id: 'i-week',
        supplierName: 'موزع المشروبات',
        totalAmount: 8000,
        paidAmount: 8000,
        remainingDebt: 0,
        createdBy: 's2',
        createdByName: 'العامل 2',
        createdAt: threeDaysAgo,
      },
      {
        id: 'i-old',
        supplierName: 'موزع القهوة',
        totalAmount: 12000,
        paidAmount: 0,
        remainingDebt: 12000,
        createdBy: 's2',
        createdByName: 'العامل 2',
        createdAt: twentyDaysAgo,
      },
    ];

    const { rerender } = render(
      <Providers>
        <SuppliersPage
          profileOverride={{ uid: 'owner-1', name: 'المالك', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    expect(screen.getByText('بواسطة: العامل 1')).toBeInTheDocument();
    expect(screen.getAllByText('بواسطة: العامل 2').length).toBe(2);

    const dateGroup = screen.getByRole('group', { name: 'تصفية حسب التاريخ' });
    fireEvent.click(within(dateGroup).getByRole('button', { name: 'اليوم' }));
    expect(screen.getByText('موزع الحليب')).toBeInTheDocument();
    expect(screen.queryByText('موزع المشروبات')).not.toBeInTheDocument();

    fireEvent.click(within(dateGroup).getByRole('button', { name: 'هذا الأسبوع' }));
    expect(screen.getByText('موزع الحليب')).toBeInTheDocument();
    expect(screen.getByText('موزع المشروبات')).toBeInTheDocument();
    expect(screen.queryByText('موزع القهوة')).not.toBeInTheDocument();

    fireEvent.click(within(dateGroup).getByRole('button', { name: 'الكل' }));
    const searchInput = screen.getByLabelText('بحث في قائمة الموردين');
    fireEvent.change(searchInput, { target: { value: 'القهوة' } });
    expect(screen.getByText('موزع القهوة')).toBeInTheDocument();
    expect(screen.queryByText('موزع الحليب')).not.toBeInTheDocument();

    // Staff must NOT see attribution badges
    rerender(
      <Providers>
        <SuppliersPage
          profileOverride={{ uid: 's1', name: 'العامل 1', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );
    expect(screen.queryByTestId('staff-attribution-badge')).not.toBeInTheDocument();
  });

  it('keeps Android build matrix intact and hardens build-apk.yml with trap keystore cleanup', () => {
    const root = process.cwd();
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain("node-version: '20'");
    expect(workflow).toContain("java-version: '17'");
    expect(workflow).toContain("distribution: 'temurin'");
    expect(workflow).toContain("trap 'rm -f \"${KEYSTORE_FILE}\"' EXIT INT TERM");
    expect(workflow).toContain('umask 077');

    const viteConfig = fs.readFileSync(path.join(root, 'vite.config.js'), 'utf8');
    expect(viteConfig).toContain("base: './'");

    const capConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
    expect(capConfig.webDir).toBe('dist');
  });
});
