import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
let nextToastId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = nextToastId++;
      setToasts((prev) => [...prev, { id, tone, message }]);
      window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => {
          const borderColor =
            toast.tone === 'success'
              ? 'border-[#34D399]/60'
              : toast.tone === 'error'
                ? 'border-[#F87171]/60'
                : 'border-[#FF6600]/60';
          const tagColor =
            toast.tone === 'success'
              ? 'text-[#34D399]'
              : toast.tone === 'error'
                ? 'text-[#F87171]'
                : 'text-[#FF6600]';
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start justify-between gap-3 border ${borderColor} bg-[#1C1C1C] px-4 py-3 shadow-lg`}
            >
              <div>
                <div className={`text-[10px] uppercase tracking-[0.18em] ${tagColor}`}>
                  {toast.tone}
                </div>
                <div className="mt-0.5 text-xs text-white">{toast.message}</div>
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss notification"
                className="text-[#A1A1A1] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
