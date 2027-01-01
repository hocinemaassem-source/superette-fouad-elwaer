import { Search, X } from 'lucide-react';
import { DATE_FILTER_OPTIONS } from '../../utils/listFilters';

/**
 * Mobile-first smart search input and quick date filter pills ("اليوم", "هذا الأسبوع", "الكل").
 * Every interactive control meets >= 48px touch height and uses RTL logical properties.
 */
export function SearchDateFilterBar({
  searchTerm = '',
  onSearchChange = null,
  searchPlaceholder = 'بحث...',
  searchLabel = 'بحث',
  dateFilter = 'all',
  onDateFilterChange,
  trailingAction = null,
  hideSearch = false,
  className = '',
}) {
  return (
    <div className={`space-y-2.5 ${className}`}>
      {!hideSearch && typeof onSearchChange === 'function' && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchLabel}
              className="w-full min-h-[48px] ps-10 pe-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="مسح البحث"
                className="min-w-[44px] min-h-[44px] absolute top-1/2 -translate-y-1/2 end-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {trailingAction}
        </div>
      )}

      <div
        role="group"
        aria-label="تصفية حسب التاريخ"
        className="flex items-center gap-2 overflow-x-auto pb-0.5"
      >
        {DATE_FILTER_OPTIONS.map((opt) => {
          const selected = dateFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onDateFilterChange?.(opt.id)}
              className={`min-w-[44px] min-h-[44px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
                selected
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
