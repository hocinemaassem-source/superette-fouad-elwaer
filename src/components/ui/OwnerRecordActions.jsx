import { Pencil, Trash2 } from 'lucide-react';

/**
 * Owner-only Edit & Delete action row enforcing minimum 44px touch targets
 * and consistent RTL dark/light styling. Renders nothing for non-owner roles.
 */
export function OwnerRecordActions({
  isOwner,
  onEdit,
  onDelete,
  editLabel = 'تعديل',
  deleteLabel = 'حذف',
  itemLabel = '',
  disabled = false,
  className = '',
}) {
  if (!isOwner) return null;

  const editAria = itemLabel ? `تعديل ${itemLabel}` : editLabel;
  const deleteAria = itemLabel ? `حذف ${itemLabel}` : deleteLabel;

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={onEdit}
        aria-label={editAria}
        className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
      >
        <Pencil className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
        <span>{editLabel}</span>
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={onDelete}
        aria-label={deleteAria}
        className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900 font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{deleteLabel}</span>
      </button>
    </div>
  );
}
