import { StoreLogo } from '../StoreLogo';

export function AppSplash({ message = 'جاري تحميل التطبيق...' }) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-5 px-6 bg-slate-50 dark:bg-slate-950 text-center"
      role="status"
      aria-live="polite"
    >
      <StoreLogo size="lg" />
      <div className="space-y-2">
        <div className="w-40 h-2 mx-auto rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-emerald-600 dark:bg-emerald-500 animate-pulse" />
        </div>
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">{message}</p>
      </div>
    </div>
  );
}

export function CardSkeleton({ count = 3 }) {
  return (
    <div className="space-y-3" role="status" aria-label="جاري التحميل">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 animate-pulse"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-4 w-2/5 rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-3/5 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
            </div>
            <div className="h-7 w-20 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function StatSkeleton({ count = 4 }) {
  return (
    <div className="grid grid-cols-2 gap-3" role="status" aria-label="جاري تحميل الإحصائيات">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 animate-pulse space-y-3"
        >
          <div className="h-3.5 w-2/3 rounded-md bg-slate-200 dark:bg-slate-800" />
          <div className="h-6 w-1/2 rounded-lg bg-slate-200 dark:bg-slate-800" />
        </div>
      ))}
    </div>
  );
}
