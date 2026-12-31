import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { APP_CONFIG, ROLES } from '../config/appConfig';
import { ThemeProvider } from '../context/ThemeContext';
import { BrandingProvider } from '../context/BrandingContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider, useToast } from '../components/ui/ToastContext';
import { StoreLogo } from '../components/StoreLogo';
import { MoneyAmount, PhoneNumber } from '../components/ui/LtrValue';
import { AppSplash, CardSkeleton } from '../components/ui/LoadingSkeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { LoginScreen } from '../components/auth/LoginScreen';
import { AppShell } from '../components/layout/AppShell';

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

describe('Ticket 1 Foundation — سوبيرات فؤاد الواعر', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
  });

  it('exposes white-label Arabic defaults and DZD currency', () => {
    expect(APP_CONFIG.APP_NAME).toBe('سوبيرات فؤاد الواعر');
    expect(APP_CONFIG.CURRENCY).toBe('دج');
  });

  it('renders MoneyAmount and PhoneNumber with isolated dir="ltr" and دج currency', () => {
    const { container } = render(
      <div>
        <MoneyAmount amount={12500} />
        <PhoneNumber value="0555 12 34 56" />
      </div>
    );
    expect(screen.getByText('دج')).toBeInTheDocument();
    const ltrSpans = container.querySelectorAll('[dir="ltr"]');
    expect(ltrSpans.length).toBe(2);
    expect(ltrSpans[1].textContent).toBe('0555 12 34 56');
  });

  it('renders bundled store-logo.png by default and custom Base64 image when provided', () => {
    const { rerender } = render(
      <Providers>
        <StoreLogo size="md" showName />
      </Providers>
    );
    const defaultImg = screen.getByRole('img', { name: 'شعار سوبيرات فؤاد الواعر' });
    expect(defaultImg).toBeInTheDocument();
    expect(defaultImg.getAttribute('src')).toBeTruthy();
    expect(screen.getByText('سوبيرات فؤاد الواعر')).toBeInTheDocument();

    const sampleBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    rerender(
      <Providers>
        <StoreLogo size="md" logoOverride={sampleBase64} nameOverride="متجر مخصص" showName />
      </Providers>
    );
    const img = screen.getByRole('img', { name: 'شعار متجر مخصص' });
    expect(img).toHaveAttribute('src', sampleBase64);
  });

  it('renders LoginScreen with RTL inputs, Dark/Light toggle, and no public self-registration UI', () => {
    render(
      <Providers>
        <LoginScreen />
      </Providers>
    );

    expect(screen.getByRole('heading', { name: 'سوبيرات فؤاد الواعر' })).toBeInTheDocument();
    expect(screen.getByLabelText('البريد الإلكتروني')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByLabelText('كلمة المرور')).toHaveAttribute('dir', 'ltr');

    // Toggle Dark mode
    const themeBtn = screen.getByRole('button', { name: /الوضع الليلي/ });
    fireEvent.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Public self-registration / sign-up UI must be disabled
    expect(screen.queryByRole('button', { name: /إعداد حساب المالك لأول مرة/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('اسم المالك')).not.toBeInTheDocument();
  });

  it('renders Owner role-based bottom navigation with 5 tabs', () => {
    render(
      <Providers>
        <AppShell
          profileOverride={{
            uid: 'owner-1',
            name: 'فؤاد الواعر',
            role: ROLES.OWNER,
            active: true,
          }}
        />
      </Providers>
    );

    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    expect(nav).toHaveTextContent('الرئيسية');
    expect(nav).toHaveTextContent('الديون');
    expect(nav).toHaveTextContent('الموردون');
    expect(nav).toHaveTextContent('الصندوق');
    expect(nav).toHaveTextContent('المزيد');
  });

  it('renders Staff Fast Add-Only navigation with 4 tabs and zero edit/delete controls', () => {
    render(
      <Providers>
        <AppShell
          profileOverride={{
            uid: 'staff-1',
            name: 'أحمد الموظف',
            role: ROLES.STAFF,
            active: true,
          }}
        />
      </Providers>
    );

    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    expect(nav).toHaveTextContent('إضافة سريعة');
    expect(nav).toHaveTextContent('الديون');
    expect(nav).toHaveTextContent('المصاريف');
    expect(nav).toHaveTextContent('المناوبة');

    expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
  });

  it('supports all 5 UI states: Loading, Empty, Error with Retry, and Success Toast', () => {
    const onRetry = vi.fn();
    const onAction = vi.fn();

    function ToastTrigger() {
      const { showToast } = useToast();
      return (
        <button
          type="button"
          onClick={() => showToast({ message: 'تم الحفظ بنجاح', type: 'success' })}
        >
          trigger-toast
        </button>
      );
    }

    render(
      <Providers>
        <AppSplash />
        <CardSkeleton count={2} />
        <EmptyState title="قائمة فارغة" actionLabel="أضف الآن" onAction={onAction} />
        <ErrorBanner message="خطأ في الشبكة" onRetry={onRetry} />
        <ToastTrigger />
      </Providers>
    );

    fireEvent.click(screen.getByRole('button', { name: 'أضف الآن' }));
    expect(onAction).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'trigger-toast' }));
    expect(screen.getByText('تم الحفظ بنجاح')).toBeInTheDocument();
  });

  it('navigates cleanly across all 5 Owner tabs and 4 More sub-views with zero blank screens', () => {
    const { container } = render(
      <Providers>
        <AppShell
          profileOverride={{ uid: 'o1', name: 'فؤاد الواعر', role: ROLES.OWNER, active: true }}
        />
      </Providers>
    );

    for (const label of ['الرئيسية', 'الديون', 'الموردون', 'الصندوق', 'المزيد']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(container.querySelector('main')?.textContent?.trim().length).toBeGreaterThan(0);
    }

    for (const subLabel of ['قائمة النواقص', 'طلبات التصحيح', 'الهوية والشعار', 'النسخ الاحتياطي']) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(subLabel) }));
      expect(container.querySelector('main')?.textContent?.trim().length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole('button', { name: /العودة إلى القائمة/ }));
    }
  });

  it('navigates cleanly across all 4 Staff tabs and 5 Quick Add actions with zero edit/delete controls', () => {
    const { container } = render(
      <Providers>
        <AppShell
          profileOverride={{ uid: 's1', name: 'أحمد الموظف', role: ROLES.STAFF, active: true }}
        />
      </Providers>
    );

    for (const action of ['تسجيل دين', 'تسجيل دفعة', 'فاتورة مورد', 'مصروف يومي', 'تنبيه نقص']) {
      fireEvent.click(screen.getByRole('button', { name: action }));
      expect(container.querySelector('main')?.textContent?.trim().length).toBeGreaterThan(0);
    }

    for (const tab of ['إضافة سريعة', 'الديون', 'المصاريف', 'المناوبة']) {
      fireEvent.click(screen.getByRole('button', { name: tab }));
      expect(container.querySelector('main')?.textContent?.trim().length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /حذف/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /تعديل/ })).not.toBeInTheDocument();
    }
  });
});
