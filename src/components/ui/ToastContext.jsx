import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext({
  showToast: () => {},
  dismiss: () => {},
});

const STYLES = {
  success:
    'bg-emerald-600 text-white border-emerald-500 shadow-emerald-950/20',
  error:
    'bg-rose-600 text-white border-rose-500 shadow-rose-950/20',
  info:
    'bg-slate-800 text-white border-slate-700 shadow-slate-950/20 dark:bg-slate-700',
};

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timerRef = useRef(null);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    ({ message, type = 'success', duration = 3200 }) => {
      if (!message) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setToast({ id: Date.now(), message, type });
      timerRef.current = setTimeout(() => {
        setToast(null);
        timerRef.current = null;
      }, duration);
    },
    []
  );

  const Icon = toast ? ICONS[toast.type] || Info : Info;

  return (
    <ToastContext.Provider value={{ showToast, dismiss }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-24 z-50 flex justify-center pointer-events-none"
        >
          <div
            className={`pointer-events-auto max-w-md w-full rounded-2xl border px-4 py-3 shadow-lg flex items-center gap-3 ${
              STYLES[toast.type] || STYLES.info
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
            <p className="text-sm font-semibold flex-1 leading-snug">{toast.message}</p>
            <button
              type="button"
              onClick={dismiss}
              aria-label="إغلاق الإشعار"
              className="min-w-[48px] min-h-[48px] -my-2 -me-2 rounded-xl flex items-center justify-center hover:bg-white/15 transition"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
