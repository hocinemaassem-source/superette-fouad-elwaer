import { useEffect, useState } from 'react';

function readInitialOnlineState() {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

/**
 * Tracks browser/WebView online/offline state reactively for the sync badge.
 */
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(readInitialOnlineState);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    // Sync immediately in case connectivity changed before listeners attached.
    setIsOnline(readInitialOnlineState());

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
