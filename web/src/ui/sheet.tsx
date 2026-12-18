// 下から出る入力画面（スマホ）／中央のダイアログ（PC）
import { type ReactNode, useEffect, useRef } from "react";

export function Sheet({ title, onClose, leading, trailing, children, labelledBy }: {
  title: string; onClose: () => void; leading?: ReactNode; trailing?: ReactNode; children: ReactNode; labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [onClose]);
  const id = labelledBy ?? `sheet-${title}`;
  return (
    <div className="backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
        <div className="grabber" />
        <div className="sheet-head">
          <div style={{ minWidth: 90 }}>{leading ?? <button type="button" className="btn" onClick={onClose}>閉じる</button>}</div>
          <div className="title" id={id}>{title}</div>
          <div style={{ minWidth: 90, display: "flex", justifyContent: "flex-end" }}>{trailing}</div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** 確認ダイアログ */
export function Confirm({ title, message, confirmLabel, danger, onConfirm, onCancel }: {
  title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Sheet title={title} onClose={onCancel} leading={<button type="button" className="btn" onClick={onCancel}>キャンセル</button>}>
      <div className="stack-s">
        <div className="muted" style={{ whiteSpace: "pre-line" }}>{message}</div>
        <button type="button" className={`btn btn-block ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} autoFocus>{confirmLabel}</button>
      </div>
    </Sheet>
  );
}
