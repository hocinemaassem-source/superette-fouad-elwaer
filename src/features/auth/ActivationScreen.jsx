import { useState } from 'react';
import { KeyRound, Moon, Sun, ShieldCheck, AlertTriangle } from 'lucide-react';
import { StoreLogo } from '../../components/StoreLogo';
import { useActivation } from '../../context/ActivationContext';
import { useBranding } from '../../context/BrandingContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../components/ui/ToastContext';
import { useSubmitLock } from '../../hooks/useSubmitLock';
import { triggerLightHaptic } from '../../services/nativeBridge';
import { isFirebaseConfigured } from '../../firebase/config';
import { normalizeActivationCode } from '../../services/deviceLock';

export function ActivationScreen() {
  const { activateWithCode, revocationError } = useActivation();
  const { storeName } = useBranding();
  const { isDark, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const { isSubmitting: submitting, runWithLock } = useSubmitLock();

  const [codeInput, setCodeInput] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    await runWithLock(async () => {
      setError('');
      const cleanCode = normalizeActivationCode(codeInput);
      if (!cleanCode) {
        setError('يرجى إدخال كود التفعيل أولاً.');
        return;
      }

      try {
        await activateWithCode(cleanCode);
        await triggerLightHaptic();
        showToast({ message: 'تم تفعيل التطبيق على هذا الجهاز بنجاح.', type: 'success' });
      } catch (err) {
        const msg = err.message || 'كود التفعيل غير صالح أو موقوف.';
        setError(msg);
        showToast({ message: msg, type: 'error' });
      }
    });
  };

  const activeError = error || revocationError;

  return (
    <div className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-y-auto px-4 pt-safe-screen pb-safe">
      <header className="w-full max-w-md mx-auto flex items-center justify-between py-2 shrink-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>نسخة مرخّصة • 3 مستخدمين</span>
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
        <div className="flex flex-col items-center text-center mb-6">
          <StoreLogo size="lg" />
          <h1 className="mt-4 text-2xl font-extrabold text-slate-900 dark:text-slate-50">
            تفعيل التطبيق 🔑
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {storeName} — أدخل كود التفعيل المخصّص لهذا الهاتف
          </p>
        </div>

        {!isFirebaseConfigured && (
          <div
            role="status"
            className="mb-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              يرجى إعداد مفاتيح Firebase في ملف <span dir="ltr" className="font-mono font-bold">.env</span> للتحقق من كود التفعيل.
            </p>
          </div>
        )}

        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-5 sm:p-6">
          {activeError && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3.5 py-3 text-xs font-bold text-rose-800 dark:text-rose-200"
            >
              {activeError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="activation-code-input"
                className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-1.5"
              >
                كود التفعيل
              </label>
              <input
                id="activation-code-input"
                type="text"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="FOUAD-2026-OWNER"
                maxLength={64}
                className="w-full min-h-[52px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-center font-mono text-base font-extrabold tracking-widest uppercase placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[52px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.99] text-white font-extrabold text-base shadow-sm shadow-emerald-600/20 transition inline-flex items-center justify-center gap-2"
            >
              <KeyRound className="w-5 h-5" aria-hidden="true" />
              <span>{submitting ? 'جاري التحقق والتفعيل...' : 'تفعيل الآن'}</span>
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
            كل كود تفعيل يعمل على جهاز واحد فقط. في حال تغيير الهاتف يرجى التواصل مع المطور.
          </p>
        </section>
      </main>

      <footer className="text-center py-3 text-xs text-slate-400 dark:text-slate-500">
        {storeName} • نظام محمي ضد النسخ غير المصرّح به
      </footer>
    </div>
  );
}
