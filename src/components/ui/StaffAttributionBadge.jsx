import { User } from 'lucide-react';
import { getRecordAuthorName } from '../../utils/listFilters';

/**
 * Subtle Owner-only audit trail badge showing who created a record.
 * Renders nothing for non-owner users or records without attribution metadata.
 */
export function StaffAttributionBadge({ record, isOwner = false, className = '' }) {
  if (!isOwner) return null;
  const authorName = getRecordAuthorName(record);
  if (!authorName) return null;

  return (
    <span
      data-testid="staff-attribution-badge"
      className={`inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold ${className}`}
    >
      <User className="w-3 h-3 shrink-0 text-slate-400 dark:text-slate-400" aria-hidden="true" />
      <span className="truncate">بواسطة: {authorName}</span>
    </span>
  );
}
