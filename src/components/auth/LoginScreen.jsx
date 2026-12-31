import { useState } from 'react';
import {
  Eye,
  EyeOff,
  LogIn,
  Moon,
  Sun,
  ShieldCheck,
  UserPlus,
  AlertTriangle,
} from 'lucide-react';
import { StoreLogo } from '../StoreLogo';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../ui/ToastContext';
import { APP_CONFIG } from '../../config/appConfig';
import { isFirebaseConfigured } from '../../firebase/config';

export function LoginScreen() {
  const { signIn, setupFirstOwner, canBootstrapOwner, authError } = useAuth();
  const { storeName } = useBranding();
  const { isDark, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState('login'); // 'login' | 'setup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!email.trim() || !password) {
      setFormError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    if (mode === 'setup' && name.trim().length < 2) {
      setFormError('يرجى إدخال اسم المالك.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'setup') {
        await setupFirstOwner({ name, email, password });
        showToast({ message: 'تم إنشاء حساب المالك بنجاح.', type: 'success' });
      } else {
        await signIn(email, password);
        showToast({ message: 'مرحباً بك! تم تسجيل الدخول بنجاح.', type: 'success' });
      }
    } catch (err) {
      setFormError(err.message || 'تعذّر إتمام العملية.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = formError || authError;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between px-4 pt-safe pb-safe">
      {/* Top Bar with Theme Toggle */}
      <header className="w-full max-w-md mx-auto flex items-center justify-between py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>نظام محمي بالصلاحيات</span>
        </span>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
          className="min-w-[48px] min-h-[48px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-sm active:scale-95 transition"
        >
          {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
        </button>
      </header>

      {/* Main Auth Card */}
      <main className="w-full max-w-md mx-auto my-auto py-6">
        <div className="flex flex-col items-center text-center mb-6">
          <StoreLogo size="lg" />
          <h1 className="mt-4 text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            {storeName}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {APP_CONFIG.APP_SUBTITLE}
          </p>
        </div>

        {!isFirebaseConfigured && (
          <div
            role="status"
            className="mb-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <p className="font-bold mb-0.5">إعداد Firebase مطلوب للاتصال السحابي</p>
              <p>
                انسخ ملف <span dir="ltr" className="font-mono font-bold">.env.example</span> إلى{' '}
                <span dir="ltr" className="font-mono font-bold">.env</span> وأضف مفاتيح مشروع
                Firebase الخاص بالسوبيرات.
              </p>
            </div>
          </div>
        )}

        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-50">
              {mode === 'setup' ? 'إعداد حساب المالك لأول مرة' : 'تسجيل الدخول'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {mode === 'setup'
                ? 'أنشئ حساب المالك الرئيسي للتحكم الكامل وإضافة الموظفين.'
                : 'أدخل بريدك الإلكتروني وكلمة المرور للوصول حسب صلاحياتك.'}
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200"
            >
              {activeError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'setup' && (
              <div>
                <label
                  htmlFor="owner-name"
                  className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  اسم المالك
                </label>
                <input
                  id="owner-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: فؤاد الواعر"
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
              >
                البريد الإلكتروني
              </label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@superette.dz"
                className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
              >
                كلمة المرور
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] ps-12 pe-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-left focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute inset-y-0 start-0 min-w-[48px] min-h-[48px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.99] text-white font-extrabold text-base shadow-sm shadow-emerald-600/20 transition inline-flex items-center justify-center gap-2"
            >
              {mode === 'setup' ? (
                <>
                  <UserPlus className="w-5 h-5" aria-hidden="true" />
                  <span>{submitting ? 'جاري إنشاء الحساب...' : 'إنشاء حساب المالك'}</span>
                </>
              ) : (
                <>
                  <LogIn className="w-5 h-5" aria-hidden="true" />
                  <span>{submitting ? 'جاري الدخول...' : 'دخول إلى التطبيق'}</span>
                </>
              )}
            </button>
          </form>

          {canBootstrapOwner && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-center">
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setMode((prev) => (prev === 'login' ? 'setup' : 'login'));
                }}
                className="min-h-[48px] px-4 rounded-xl text-sm font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition w-full"
              >
                {mode === 'setup'
                  ? 'العودة إلى تسجيل الدخول'
                  : 'أول تشغيل؟ إعداد حساب المالك لأول مرة'}
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="text-center py-3 text-xs text-slate-400 dark:text-slate-500">
        العملة المعتمدة: {APP_CONFIG.CURRENCY} • يعمل بدون إنترنت مع المزامنة التلقائية
      </footer>
    </div>
  );
}
