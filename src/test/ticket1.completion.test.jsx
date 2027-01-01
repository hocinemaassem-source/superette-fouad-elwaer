import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../components/ui/ToastContext';
import { SyncStatusBadge } from '../components/ui/SyncStatusBadge';
import { MoneyAmount, PhoneNumber } from '../components/ui/LtrValue';
import { AppShell } from '../components/layout/AppShell';
import { AddCustomerModal } from '../features/credits/AddCustomerModal';
import { TransactionModal } from '../features/credits/TransactionModal';
import { useSubmitLock } from '../hooks/useSubmitLock';
import { registerAndroidBackButton, triggerLightHaptic } from '../services/nativeBridge';
import { CREDIT_TX_TYPES, ROLES } from '../config/appConfig';

const mockAddListener = vi.fn();
const mockExitApp = vi.fn();
const mockHapticsImpact = vi.fn();
const mockCreateCustomer = vi.fn();
const mockRecordCreditTransaction = vi.fn();

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (...args) => mockAddListener(...args),
    exitApp: (...args) => mockExitApp(...args),
  },
}));

vi.mock('@capacitor/haptics', () => ({
  Haptics: {
    impact: (...args) => mockHapticsImpact(...args),
  },
  ImpactStyle: {
    Light: 'LIGHT',
    Medium: 'MEDIUM',
    Heavy: 'HEAVY',
  },
}));

vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setStyle: vi.fn().mockResolvedValue(undefined),
    setBackgroundColor: vi.fn().mockResolvedValue(undefined),
  },
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}));

vi.mock('@capacitor/splash-screen', () => ({
  SplashScreen: {
    hide: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../features/credits/creditService', () => ({
  createCustomer: (...args) => mockCreateCustomer(...args),
  recordCreditTransaction: (...args) => mockRecordCreditTransaction(...args),
  submitCorrectionRequest: vi.fn().mockResolvedValue(undefined),
  updateCreditSettings: vi.fn().mockResolvedValue(undefined),
}));

function Providers({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>
          <AuthProvider>{children}</AuthProvider>
        </BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Ticket 1 Completion — Sync Badge, Submit Lock, Back Button, Haptics & LTR', () => {
  const originalOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  const setNavigatorOnLine = (value) => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => value,
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setNavigatorOnLine(true);
    delete window.Capacitor;
    mockAddListener.mockResolvedValue({ remove: vi.fn() });
    mockHapticsImpact.mockResolvedValue(undefined);
    mockCreateCustomer.mockResolvedValue({ id: 'cust-1' });
    mockRecordCreditTransaction.mockResolvedValue({ nextBalance: 2500 });
  });

  afterEach(() => {
    if (originalOnLine) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLine);
    }
    delete window.Capacitor;
  });

  it('SyncStatusBadge displays green "متصل" online and amber "أوفلاين - محفوظ محلياً" offline', () => {
    render(<SyncStatusBadge />);
    const badge = screen.getByRole('status');
    expect(badge).toHaveTextContent('متصل');
    expect(badge).toHaveAttribute('data-sync-status', 'online');

    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(badge).toHaveTextContent('أوفلاين - محفوظ محلياً');
    expect(badge).toHaveAttribute('data-sync-status', 'offline');

    act(() => {
      setNavigatorOnLine(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(badge).toHaveTextContent('متصل');
    expect(badge).toHaveAttribute('data-sync-status', 'online');
  });

  it('AppShell renders SyncStatusBadge inside the sticky top header', () => {
    render(
      <Providers>
        <AppShell
          profileOverride={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    const header = document.querySelector('header');
    expect(header).toHaveTextContent('متصل');

    act(() => {
      setNavigatorOnLine(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(header).toHaveTextContent('أوفلاين - محفوظ محلياً');
  });

  it('useSubmitLock blocks synchronous double-taps before React re-renders', async () => {
    let resolveAction;
    const actionSpy = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAction = resolve;
        })
    );

    function Harness() {
      const { isSubmitting, runWithLock } = useSubmitLock();
      return (
        <button
          type="button"
          onClick={() => {
            void runWithLock(actionSpy);
          }}
        >
          {isSubmitting ? 'جاري الحفظ...' : 'حفظ'}
        </button>
      );
    }

    render(<Harness />);
    const btn = screen.getByRole('button', { name: 'حفظ' });

    // Fire two clicks synchronously in the same tick
    act(() => {
      btn.click();
      btn.click();
    });

    expect(actionSpy).toHaveBeenCalledTimes(1);
    expect(btn).toHaveTextContent('جاري الحفظ...');

    await act(async () => {
      resolveAction();
    });
    expect(btn).toHaveTextContent('حفظ');
  });

  it('AddCustomerModal shows "جاري الحفظ...", triggers light haptic on save, and guards double-submit', async () => {
    window.Capacitor = { isNativePlatform: () => true };
    let resolveSave;
    mockCreateCustomer.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        })
    );

    const onClose = vi.fn();
    render(
      <Providers>
        <AddCustomerModal
          open
          onClose={onClose}
          profile={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER }}
          defaultCreditLimit={5000}
        />
      </Providers>
    );

    fireEvent.change(screen.getByLabelText(/الاسم الكامل/), { target: { value: 'كريم بن علي' } });
    fireEvent.change(screen.getByLabelText(/رقم الهاتف/), { target: { value: '0555123456' } });

    const submitBtn = screen.getByRole('button', { name: 'حفظ حساب الزبون' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(mockCreateCustomer).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'جاري الحفظ...' })).toBeDisabled();

    await act(async () => {
      resolveSave({ id: 'cust-1' });
    });

    await waitFor(() => {
      expect(mockHapticsImpact).toHaveBeenCalledWith({ style: 'LIGHT' });
      expect(screen.getByText(/تمت إضافة حساب الزبون/)).toBeInTheDocument();
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('TransactionModal isolates formatted amount in toast and triggers light haptic on save', async () => {
    window.Capacitor = { isNativePlatform: () => true };
    const onClose = vi.fn();

    render(
      <Providers>
        <TransactionModal
          open
          onClose={onClose}
          customer={{ id: 'c1', fullName: 'أمين', currentBalance: 1000, creditLimit: 5000 }}
          initialType={CREDIT_TX_TYPES.DEBT}
          profile={{ uid: 'o1', name: 'فؤاد', role: ROLES.OWNER }}
        />
      </Providers>
    );

    fireEvent.change(screen.getByLabelText(/المبلغ/), { target: { value: '1500' } });
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد تسجيل الدين' }));

    await waitFor(() => {
      expect(mockRecordCreditTransaction).toHaveBeenCalledTimes(1);
      expect(mockHapticsImpact).toHaveBeenCalledWith({ style: 'LIGHT' });
      const toast = screen.getByRole('status');
      expect(toast.textContent).toContain('\u2066');
      expect(toast.textContent).toContain('\u2069');
      expect(toast.textContent).toContain('دج');
    });
  });

  it('triggerLightHaptic calls native Haptics.impact(Light) and safely no-ops on web', async () => {
    await triggerLightHaptic();
    expect(mockHapticsImpact).not.toHaveBeenCalled();

    window.Capacitor = { isNativePlatform: () => true };
    await triggerLightHaptic();
    expect(mockHapticsImpact).toHaveBeenCalledWith({ style: 'LIGHT' });
  });

  it('registerAndroidBackButton removes listener even if disposed before addListener resolves', async () => {
    window.Capacitor = { isNativePlatform: () => true };
    const removeSpy = vi.fn();
    let resolveAdd;
    mockAddListener.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAdd = resolve;
        })
    );

    const cleanup = registerAndroidBackButton({
      canNavigateBack: () => false,
      onNavigateBack: vi.fn(),
      onExitPrompt: vi.fn(),
    });

    cleanup();
    await act(async () => {
      resolveAdd({ remove: removeSpy });
    });

    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('AppShell hardware back button steps back More sub-view -> More -> Home -> exit toast -> exitApp', async () => {
    window.Capacitor = { isNativePlatform: () => true };
    let latestBackHandler = null;
    mockAddListener.mockImplementation((_event, cb) => {
      latestBackHandler = cb;
      return Promise.resolve({ remove: vi.fn() });
    });

    render(
      <Providers>
        <AppShell
          profileOverride={{ uid: 'o1', name: 'فؤاد الواعر', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    // Navigate to More -> Branding sub-view
    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    fireEvent.click(screen.getByRole('button', { name: /الهوية والشعار/ }));
    expect(screen.getByRole('heading', { name: 'الشعار وهوية المتجر' })).toBeInTheDocument();

    // 1st Back: sub-view -> More menu
    act(() => {
      latestBackHandler();
    });
    expect(screen.getByText('إدارة وإعدادات المالك')).toBeInTheDocument();

    // 2nd Back: More menu -> Home tab
    act(() => {
      latestBackHandler();
    });
    expect(screen.getByText('لوحة متابعة المالك المباشرة')).toBeInTheDocument();

    // 3rd Back on Home: show exact Arabic toast prompt
    act(() => {
      latestBackHandler();
    });
    expect(screen.getByText('اضغط مرة أخرى للخروج')).toBeInTheDocument();
    expect(mockExitApp).not.toHaveBeenCalled();

    // 4th Back within 2 seconds: exitApp()
    act(() => {
      latestBackHandler();
    });
    expect(mockExitApp).toHaveBeenCalledTimes(1);
  });

  it('isolates DZD currency amounts and phone numbers with dir="ltr"', () => {
    const { container } = render(
      <div>
        <MoneyAmount amount={-3450.5} />
        <PhoneNumber value="0661 22 33 44" />
      </div>
    );
    const ltrNodes = container.querySelectorAll('[dir="ltr"]');
    expect(ltrNodes.length).toBe(2);
    expect(ltrNodes[0].textContent).toContain('3');
    expect(ltrNodes[1].textContent).toBe('0661 22 33 44');
  });
});
