import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { APP_CONFIG, COLLECTIONS, CREDIT_TX_TYPES, ROLES } from '../config/appConfig';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { buildJsonBackupPayload, serializeFirestoreValue } from '../services/exportJsonBackup';

vi.mock('../firebase/config', () => ({
  isFirebaseConfigured: false,
  db: null,
  auth: null,
  app: null,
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

import { OwnerDashboardPage } from '../features/dashboard/OwnerDashboardPage';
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

describe('Ticket B — Gold Master V1.0 Polish & Release Readiness', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(mockStore).forEach((k) => {
      mockStore[k] = [];
    });
  });

  it('ConfirmModal renders accessible Arabic dialog with confirm/cancel and disables while submitting', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <ConfirmModal
        open
        title="تأكيد إغلاق المناوبة"
        message="هل أنت متأكد؟"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'إلغاء' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmModal
        open
        title="تأكيد إغلاق المناوبة"
        message="هل أنت متأكد؟"
        isSubmitting
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    expect(screen.getByRole('button', { name: 'جاري الحفظ...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'إلغاء' })).toBeDisabled();
  });

  it('buildJsonBackupPayload compiles all collections with serialized timestamps and timestamped filename', () => {
    const refDate = new Date(2027, 0, 1, 9, 5, 0);
    const ts = { toDate: () => refDate };
    expect(serializeFirestoreValue(ts)).toBe(refDate.toISOString());

    const res = buildJsonBackupPayload({
      storeName: APP_CONFIG.APP_NAME,
      referenceDate: refDate,
      customers: [{ id: 'c1', fullName: 'كريم', currentBalance: 2000 }],
      transactions: [{ id: 't1', type: CREDIT_TX_TYPES.DEBT, amount: 2000, createdAt: ts }],
      invoices: [{ id: 'i1', supplierName: 'موزع', totalAmount: 10000, createdAt: ts }],
      expenses: [{ id: 'e1', category: 'خبز', amount: 500, createdAt: ts }],
      shiftClosings: [{ id: 's1', cashInDrawer: 30000, createdAt: ts }],
    });

    expect(res.filename).toBe('superette-backup-2027-01-01_09-05.json');
    expect(res.totalRecords).toBe(5);
    const parsed = JSON.parse(res.json);
    expect(parsed.appName).toBe('سوبيرات فؤاد الواعر');
    expect(parsed.counts.total).toBe(5);
    expect(parsed.data.debts[0].createdAt).toBe(refDate.toISOString());
  });

  it('OwnerDashboardPage shows JSON backup button ONLY for owner and hides it strictly for staff', async () => {
    mockStore[COLLECTIONS.CUSTOMERS] = [{ id: 'c1', fullName: 'كريم', currentBalance: 2000 }];

    const createUrlSpy = vi.fn(() => 'blob:mock-json');
    const revokeUrlSpy = vi.fn();
    globalThis.URL.createObjectURL = createUrlSpy;
    globalThis.URL.revokeObjectURL = revokeUrlSpy;

    const { rerender } = render(
      <Providers>
        <OwnerDashboardPage
          onNavigate={vi.fn()}
          profileOverride={{ uid: 's1', name: 'أحمد', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    expect(screen.queryByRole('button', { name: 'تصدير نسخة احتياطية (JSON)' })).not.toBeInTheDocument();

    rerender(
      <Providers>
        <OwnerDashboardPage
          onNavigate={vi.fn()}
          profileOverride={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    const backupBtn = screen.getByRole('button', { name: 'تصدير نسخة احتياطية (JSON)' });
    expect(backupBtn).toBeInTheDocument();
    fireEvent.click(backupBtn);

    await waitFor(() => {
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('audits standalone Android APK config, manifest permissions, and GitHub Actions workflow', () => {
    const root = process.cwd();

    const viteConfig = fs.readFileSync(path.join(root, 'vite.config.js'), 'utf8');
    expect(viteConfig).toContain("base: './'");

    const capConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
    expect(capConfig.webDir).toBe('dist');

    const manifest = fs.readFileSync(
      path.join(root, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(manifest).not.toContain('WRITE_EXTERNAL_STORAGE');
    expect(manifest).not.toContain('READ_EXTERNAL_STORAGE');

    const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-apk.yml'), 'utf8');
    expect(workflow).toContain("node-version: '20'");
    expect(workflow).toContain("java-version: '17'");
    expect(workflow).toContain("distribution: 'temurin'");
    expect(workflow).toContain('./gradlew assembleDebug');
    expect(workflow).toContain('sha256sum');
    expect(workflow).toContain('actions/upload-artifact@v4');
  });
});
