// 画面下に短く出すお知らせ
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";

interface ToastAPI {
  show(message: string): void;
  error(e: unknown): void;
}

const Ctx = createContext<ToastAPI>({ show: () => undefined, error: () => undefined });

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; error: boolean; id: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const push = useCallback((message: string, error: boolean) => {
    window.clearTimeout(timer.current);
    setToast({ message, error, id: Date.now() });
    timer.current = window.setTimeout(() => setToast(null), error ? 6000 : 2800);
  }, []);
  const api = useMemo<ToastAPI>(() => ({ show: (m) => push(m, false), error: (e) => push(errorMessage(e), true) }), [push]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toast ? <div key={toast.id} className={`toast ${toast.error ? "error" : ""}`} role={toast.error ? "alert" : "status"}>{toast.message}</div> : null}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
