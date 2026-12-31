import { ThemeProvider } from './context/ThemeContext';
import { BrandingProvider } from './context/BrandingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './components/ui/ToastContext';
import { AppSplash } from './components/ui/LoadingSkeleton';
import { LoginScreen } from './components/auth/LoginScreen';
import { AppShell } from './components/layout/AppShell';
import { ErrorBanner } from './components/ui/ErrorBanner';
import { StoreLogo } from './components/StoreLogo';

function AppContent() {
  const { user, profile, loading, authError, retryProfileLoad, signOutUser } = useAuth();

  if (loading) {
    return <AppSplash message="جاري التحقق من الجلسة..." />;
  }

  if (user && !profile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-md space-y-5 text-center">
          <div className="flex justify-center">
            <StoreLogo size="lg" />
          </div>
          <ErrorBanner
            title="تعذّر تحميل صلاحيات الحساب"
            message={authError || 'يرجى المحاولة مرة أخرى أو تسجيل الخروج.'}
            onRetry={retryProfileLoad}
          />
          <button
            type="button"
            onClick={signOutUser}
            className="w-full min-h-[48px] rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return <LoginScreen />;
  }

  return <AppShell />;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <BrandingProvider>
          <AuthProvider>
            <AppContent />
          </AuthProvider>
        </BrandingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
