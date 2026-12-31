import { AlertTriangle, RefreshCw } from 'lucide-react';

export function ErrorBanner({
  title = 'تعذّر تحميل البيانات',
  message = 'يرجى التحقق من الاتصال ثم المحاولة مجدداً.',
  onRetry = null,
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4 flex flex-col gap-3"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100">{title}</h3>
          <p className="text-xs text-amber-800 dark:text-amber-200/90 mt-0.5 leading-relaxed">
            {message}
          </p>
        </div>
      </div>

      {typeof onRetry === 'function' && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[48px] w-full rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-[0.99] text-white font-bold text-sm transition inline-flex items-center justify-center gap-2"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>إعادة المحاولة</span>
        </button>
      )}
    </div>
  );
}
