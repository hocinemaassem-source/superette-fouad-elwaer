import { Clock, LogOut, Moon, Sun, ShieldCheck } from 'lucide-react';
import { StoreLogo } from '../StoreLogo';
import { useAuth } from '../../context/AuthContext';
import { useBranding } from '../../context/BrandingContext';
import { useTheme } from '../../context/ThemeContext';

/**
 * Arabic RTL waiting screen displayed to Staff 1 / Staff 2 while awaiting
 * real-time Owner approval on `users/{uid}`.
 */
export function StaffWaitingScreen() {
  const { profile, signOutUser } = useAuth();
  const { storeName } = useBranding();
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-y-auto px-4 pt-safe-screen pb-safe">
      <header className="w-full max-w-md mx-auto flex items-center justify-between py-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>التحقق من صلاحية الدخول</span>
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

      <main className="w-full max-w-md mx-auto flex-1 flex flex-col justify-center py-6">
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-6 text-center space-y-5">
          <div className="flex justify-center">
            <StoreLogo size="lg" />
          </div>

          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center animate-pulse">
            <Clock className="w-7 h-7" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-50">
              في انتظار موافقة المالك للدخول...
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {profile?.name ? `مرحباً ${profile.name}، ` : ''}
              تم إرسال طلب الدخول إلى المالك. سيتم فتح التطبيق تلقائياً فور قبول الطلب.
            </p>
          </div>

          <button
            type="button"
            onClick={signOutUser}
            className="w-full min-h-[52px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-extrabold text-sm inline-flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </main>

      <footer className="text-center py-3 text-xs text-slate-400 dark:text-slate-500">
        {storeName} • دخول محمي بموافقة المالك
      </footer>
    </div>
  );
}
