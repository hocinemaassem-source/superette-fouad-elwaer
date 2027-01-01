import { Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

/**
 * Header badge communicating real-time Online/Offline sync state in Arabic.
 * Green: "متصل" | Amber: "أوفلاين - محفوظ محلياً".
 */
export function SyncStatusBadge({ className = '' }) {
  const isOnline = useOnlineStatus();

  return (
    <span
      role="status"
      aria-live="polite"
      data-sync-status={isOnline ? 'online' : 'offline'}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold leading-none whitespace-nowrap transition-colors ${
        isOnline
          ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-800/70'
          : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-800/70'
      } ${className}`}
    >
      {isOnline ? (
        <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{isOnline ? 'متصل' : 'أوفلاين - محفوظ محلياً'}</span>
    </span>
  );
}
