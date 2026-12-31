import { useState } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { BrandingProvider } from './context/BrandingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './components/ui/ToastContext';
import { AppSplash } from './components/ui/LoadingSkeleton';
import { LoginScreen } from './components/auth/LoginScreen';
import { AppShell } from './components/layout/AppShell';
import { ErrorBanner } from './components/ui/ErrorBanner';
import { StoreLogo } from './components/StoreLogo';

function PendingOwnerBootstrapScreen() {
  const { user, setupFirstOwner, signOutUser, authError } = useAuth();
  const { showToast } = useToast();
  const [ownerName, setOwnerName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleComplete = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await setupFirstOwner({
        name: ownerName,
        email: user?.email || '',
        password: '',
      });
      showToast({ message: 'تم تفعيل حساب المالك بنجاح.', type: 'success' });
    } catch (err) {
      showToast({ message: err.message || 'يرجى تأكيد بريدك الإلكتروني أولاً.', type: 'info' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <StoreLogo size="lg" />
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-50">
            إكمال إعداد حساب المالك
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            الحساب الحالي: <span dir="ltr" className="font-bold">{user?.email}</span>
          </p>
        </div>

        <form
          onSubmit={handleComplete}
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          {authError && (
            <div
              role="alert"
              className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 px-3.5 py-3 text-xs font-semibold text-amber-900 dark:text-amber-200"
            >
              {authError}
            </div>
          )}

          <div>
            <label
              htmlFor="complete-owner-name"
              className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
            >
              اسم المالك
            </label>
            <input
              id="complete-owner-name"
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="مثال: فؤاد الواعر"
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-sm transition"
          >
            {submitting ? 'جاري التحقق والتفعيل...' : 'تأكيد البريد وإكمال إعداد المالك'}
          </button>

          <button
            type="button"
            onClick={signOutUser}
            className="w-full min-h-[48px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm"
          >
            تسجيل الخروج
          </button>
        </form>
      </div>
    </div>
  );
}

function AppContent() {
  const {
    user,
    profile,
    loading,
    authError,
    canBootstrapOwner,
    retryProfileLoad,
    signOutUser,
  } = useAuth();

  if (loading) {
    return <AppSplash message="جاري التحقق من الجلسة..." />;
  }

  if (user && !profile) {
    if (canBootstrapOwner) {
      return <PendingOwnerBootstrapScreen />;
    }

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
