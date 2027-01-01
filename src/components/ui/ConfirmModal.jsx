import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/**
 * Accessible Arabic RTL confirmation modal for destructive or critical actions
 * (e.g. closing a shift, deleting records). Enforces 48px touch targets and
 * disables buttons while `isSubmitting` is active.
 */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  variant = 'warning',
  isSubmitting = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onCancel?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, isSubmitting, onCancel]);

  if (!open) return null;

  const isDanger = variant === 'danger';
  const confirmButtonClass = isDanger
    ? 'bg-rose-600 hover:bg-rose-700 text-white'
    : 'bg-emerald-600 hover:bg-emerald-700 text-white';
  const iconWrapClass = isDanger
    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      aria-describedby="confirm-modal-desc"
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 pb-safe space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${iconWrapClass}`}
              aria-hidden="true"
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="confirm-modal-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-50"
              >
                {title}
              </h3>
              <p
                id="confirm-modal-desc"
                className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300"
              >
                {message}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            aria-label="إغلاق نافذة التأكيد"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 font-bold text-sm transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className={`min-h-[48px] px-4 rounded-xl font-extrabold text-sm disabled:opacity-60 transition ${confirmButtonClass}`}
          >
            {isSubmitting ? 'جاري الحفظ...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
