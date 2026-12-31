import { Inbox } from 'lucide-react';

export function EmptyState({
  icon: Icon = Inbox,
  title = 'لا توجد بيانات بعد',
  description = 'ابدأ بإضافة أول سجل ليظهر هنا فوراً.',
  actionLabel = '',
  onAction = null,
}) {
  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 p-7 text-center flex flex-col items-center gap-3">
      <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
        <Icon className="w-7 h-7" aria-hidden="true" />
      </div>
      <div className="space-y-1 max-w-xs">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{description}</p>
      </div>
      {actionLabel && typeof onAction === 'function' && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 min-h-[48px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-sm transition inline-flex items-center justify-center gap-2"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
