import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { COLLECTIONS, CREDIT_TX_TYPES } from '../config/appConfig';

const mockUpdateDoc = vi.fn();
const mockSetDoc = vi.fn();
const mockGetDoc = vi.fn();

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: true,
  db: { __mockDb: true },
  auth: null,
  app: null,
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ __collection: name }),
  doc: (_db, col, id) => ({ id: id || 'doc-1', __collection: col }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
  updateDoc: (...args) => mockUpdateDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  getDoc: (...args) => mockGetDoc(...args),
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
  [COLLECTIONS.CORRECTION_REQUESTS]: [],
  [COLLECTIONS.USERS]: [],
};

vi.mock('../hooks/useFirestoreCollection', () => ({
  useFirestoreCollection: (collectionName) => ({
    items: mockStore[collectionName] || [],
    loading: false,
    error: '',
    retry: vi.fn(),
  }),
}));

import { OwnerDashboardPage } from '../features/dashboard/OwnerDashboardPage';
import { OwnerSettingsPage } from '../features/settings/OwnerSettingsPage';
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

describe('Ticket 4 Strict QA & APK Readiness Audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockStore).forEach((k) => {
      mockStore[k] = [];
    });
    mockUpdateDoc.mockResolvedValue(undefined);
    mockSetDoc.mockResolvedValue(undefined);
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => ({}) });
  });

  it('OwnerDashboardPage renders 4 KPIs, filters live activity feed, and exports UTF-8 BOM CSV on web', async () => {
    const today = new Date();
    mockStore[COLLECTIONS.CUSTOMERS] = [{ id: 'c1', fullName: 'كريم', currentBalance: 7500 }];
    mockStore[COLLECTIONS.SUPPLIER_INVOICES] = [
      { id: 'i1', supplierName: 'موزع الحليب', totalAmount: 20000, remainingDebt: 6000, createdByName: 'أحمد', createdAt: today },
    ];
    mockStore[COLLECTIONS.EXPENSES] = [
      { id: 'e1', category: 'خبز', amount: 1500, staffName: 'سعيد', createdAt: today },
    ];
    mockStore[COLLECTIONS.LOW_STOCK] = [
      { id: 'l1', itemName: 'حليب', urgency: 'عاجل', resolved: false },
    ];
    mockStore[COLLECTIONS.CREDIT_TRANSACTIONS] = [
      { id: 't1', customerName: 'كريم', type: CREDIT_TX_TYPES.PAYMENT, amount: 2500, staffName: 'أحمد', createdAt: today },
    ];

    const createUrlSpy = vi.fn(() => 'blob:mock-csv');
    const revokeUrlSpy = vi.fn();
    globalThis.URL.createObjectURL = createUrlSpy;
    globalThis.URL.revokeObjectURL = revokeUrlSpy;

    render(
      <Providers>
        <OwnerDashboardPage onNavigate={vi.fn()} />
      </Providers>
    );

    // Verify 4 KPI cards
    const kpiSection = screen.getByLabelText('المؤشرات الرئيسية');
    expect(kpiSection).toHaveTextContent('إجمالي الكريدي عند الزبائن');
    expect(kpiSection).toHaveTextContent('ديون الموردين');
    expect(kpiSection).toHaveTextContent('مصاريف اليوم');
    expect(kpiSection).toHaveTextContent('نواقص عاجلة');

    // Activity feed filters
    fireEvent.click(screen.getByRole('button', { name: 'هذا الأسبوع' }));
    fireEvent.click(screen.getByRole('button', { name: 'هذا الشهر' }));
    fireEvent.click(screen.getByRole('button', { name: 'اليوم' }));

    const staffSelect = screen.getByLabelText('تصفية حسب العامل');
    fireEvent.change(staffSelect, { target: { value: 'سعيد' } });
    const feedSection = screen.getByLabelText('التقرير الفوري المرتب');
    expect(feedSection).toHaveTextContent('خبز');
    expect(feedSection).not.toHaveTextContent('موزع الحليب');

    // Click CSV export button -> triggers web Blob download
    fireEvent.click(screen.getByRole('button', { name: 'تقرير شامل' }));
    await waitFor(() => {
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('OwnerSettingsPage supports Logo section, Notifications/Backup Test buttons, and correction_requests approval', async () => {
    mockStore[COLLECTIONS.CORRECTION_REQUESTS] = [
      {
        id: 'corr-1',
        targetCollection: 'credit_transactions',
        targetDocId: 'tx-1',
        reason: 'تكرار تسجيل الدفعة بالخطأ',
        status: 'pending',
        createdByName: 'أحمد',
      },
    ];
    mockStore[COLLECTIONS.USERS] = [
      { id: 'u1', name: 'أحمد الموظف', role: 'staff', active: true },
    ];

    render(
      <Providers>
        <OwnerSettingsPage initialSection="branding" />
      </Providers>
    );

    // Logo section renders StoreLogo & store name input
    expect(screen.getByLabelText('اسم السوبيرات')).toBeInTheDocument();

    // Switch to Integrations: Telegram & Google Drive are editable; OneSignal secret inputs stay hidden while diagnostic box is visible
    fireEvent.click(screen.getByRole('button', { name: /Telegram وDrive/ }));
    expect(await screen.findByLabelText('Telegram Bot Token')).toBeInTheDocument();
    expect(screen.getByLabelText('Telegram Chat ID')).toBeInTheDocument();
    expect(screen.getByLabelText('رابط Google Apps Script Webhook')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /اختبار الاتصال \(Telegram\)/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'اختبار الاتصال' })).toBeInTheDocument();
    expect(screen.queryByLabelText('OneSignal App ID')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('OneSignal REST API Key')).not.toBeInTheDocument();
    expect(screen.getByLabelText('حالة إشعارات الدفع OneSignal')).toBeInTheDocument();
    expect(screen.getByText('غير مفعّلة')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تفعيل الإشعارات' })).toBeInTheDocument();

    // Technical diagnostic fields are hidden inside collapsed-by-default toggle
    const advToggle = screen.getByRole('button', { name: 'تشخيص متقدم (للمطور)' });
    expect(advToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('إضافة النظام (Native Plugin):')).not.toBeInTheDocument();
    expect(screen.queryByText('سجل OneSignal (Logs)')).not.toBeInTheDocument();

    // Expanding toggle reveals all developer diagnostic fields and log viewer
    fireEvent.click(advToggle);
    expect(advToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('إضافة النظام (Native Plugin):').parentElement).toHaveTextContent(
      'غير موجود'
    );
    expect(screen.getByText('حالة التوكن (Push Token):').parentElement).toHaveTextContent(
      'غير موجود'
    );
    expect(screen.getByText('حالة FCM (FCM Status):')).toBeInTheDocument();
    expect(screen.getByText('حالة OneSignal الأصلية (Native SDK):')).toBeInTheDocument();
    expect(screen.getByText('حالة الاشتراك الأصلية (Native OptedIn):')).toBeInTheDocument();
    expect(screen.getByText('معرّف الاشتراك الأصلي (Native ID):')).toBeInTheDocument();
    expect(screen.getByText('التوكن الأصلي (Native Token):')).toBeInTheDocument();
    expect(screen.getByText('سجل OneSignal (Logs)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تحديث سجل OneSignal' })).toBeInTheDocument();

    // Save Telegram settings -> writes to settings/integrations without OneSignal keys
    fireEvent.change(screen.getByLabelText('Telegram Bot Token'), {
      target: { value: '123456:TEST_TOKEN' },
    });
    fireEvent.change(screen.getByLabelText('Telegram Chat ID'), {
      target: { value: '987654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'حفظ Telegram' }));
    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'integrations', __collection: COLLECTIONS.SETTINGS }),
        expect.objectContaining({
          telegramBotToken: '123456:TEST_TOKEN',
          telegramChatId: '987654321',
        }),
        { merge: true }
      );
    });
    const savedPayload = mockSetDoc.mock.calls[0][1];
    expect(savedPayload).not.toHaveProperty('oneSignalAppId');
    expect(savedPayload).not.toHaveProperty('oneSignalRestKey');

    // Switch to Governance -> approve correction request
    fireEvent.click(screen.getByRole('button', { name: /الحوكمة والموظفون/ }));
    expect(screen.getByText('تكرار تسجيل الدفعة بالخطأ')).toBeInTheDocument();
    expect(screen.getByText('أحمد الموظف')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'اعتماد' }));
    await waitFor(() => {
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'corr-1', __collection: COLLECTIONS.CORRECTION_REQUESTS }),
        expect.objectContaining({ status: 'approved' })
      );
    });
  });

  it('verifies Pinned Android APK Build Matrix, Manifest permissions, and Git hygiene', () => {
    const root = process.cwd();

    const varsGradle = fs.readFileSync(path.join(root, 'android/variables.gradle'), 'utf8');
    expect(varsGradle).toContain('minSdkVersion = 24');
    expect(varsGradle).toContain('compileSdkVersion = 35');
    expect(varsGradle).toContain('targetSdkVersion = 35');

    const wrapperProps = fs.readFileSync(
      path.join(root, 'android/gradle/wrapper/gradle-wrapper.properties'),
      'utf8'
    );
    expect(wrapperProps).toContain('gradle-8.7');

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain("node-version: '20'");
    expect(workflow).toContain("java-version: '17'");
    expect(workflow).toContain("distribution: 'temurin'");
    expect(workflow).toContain('sha256sum');
    expect(workflow).toContain("env.TELEGRAM_BOT_TOKEN != '' && env.TELEGRAM_CHAT_ID != ''");
    expect(workflow).toContain('https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument');

    const manifest = fs.readFileSync(
      path.join(root, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(manifest).toContain('android.permission.INTERNET');
    expect(manifest).toContain('android.permission.POST_NOTIFICATIONS');
    expect(manifest).toContain('android.permission.CAMERA');
    expect(manifest).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
    expect(manifest).not.toContain('WRITE_EXTERNAL_STORAGE');
    expect(manifest).not.toContain('READ_EXTERNAL_STORAGE');

    const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('*.keystore');
    expect(gitignore).toContain('*.jks');

    const capConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
    expect(capConfig.appId).toBe('com.fouadelwaer.superette');
    expect(capConfig.webDir).toBe('dist');
  });
});
