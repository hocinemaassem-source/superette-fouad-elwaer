import { useEffect } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { BrandingProvider } from './context/BrandingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './components/ui/ToastContext';
import { AppSplash } from './components/ui/LoadingSkeleton';
import { LoginScreen } from './components/auth/LoginScreen';
import { StaffWaitingScreen } from './components/auth/StaffWaitingScreen';
import { AppShell } from './components/layout/AppShell';
import { ErrorBanner } from './components/ui/ErrorBanner';
import { StoreLogo } from './components/StoreLogo';
import { ROLES } from './config/appConfig';
import { initOneSignalNative } from './services/oneSignalNative';

function AppContent() {
  const {
    user,
    profile,
    loading,
    authError,
    approvalStatus,
    sessionNotice,
    clearSessionNotice,
    retryProfileLoad,
    signOutUser,
  } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    void initOneSignalNative();
  }, []);

  useEffect(() => {
    if (sessionNotice) {
      showToast({ message: sessionNotice, type: 'error', duration: 6000 });
      clearSessionNotice();
    }
  }, [sessionNotice, showToast, clearSessionNotice]);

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

  if (profile.role === ROLES.STAFF && approvalStatus !== 'approved') {
    return <StaffWaitingScreen />;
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
