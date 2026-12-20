import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton, cx } from "./ui";

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  dismissable?: boolean;
  headerExtra?: ReactNode;
}

export function Modal({ open, title, subtitle, onClose, children, footer, size = "md", dismissable = true, headerExtra }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement;
    const node = dialogRef.current;
    const focusable = node?.querySelector<HTMLElement>("[data-autofocus], input, textarea, select, button:not([disabled])");
    focusable?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissable) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const restore = restoreRef.current as HTMLElement | null;
      restore?.focus?.();
    };
  }, [open, dismissable, onClose]);

  if (!open) return null;

  return (
    <div
      className={cx("modal-backdrop", `modal-${size}`)}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && dismissable) onClose();
      }}
    >
      <div className="modal-panel glass" role="dialog" aria-modal="true" aria-label={title} ref={dialogRef}>
        <header className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="modal-head-extra">
            {headerExtra}
            {dismissable && <IconButton icon={X} label="Close dialog" onClick={onClose} />}
          </div>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "accent";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, message, detail, confirmLabel, cancelLabel = "Cancel", tone = "danger", busy, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? () => undefined : onCancel}
      dismissable={!busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={cx("btn", tone === "danger" ? "btn-danger" : "btn-primary")} onClick={onConfirm} disabled={busy} data-autofocus>
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-message">{message}</p>
      {detail && <pre className="confirm-detail">{detail}</pre>}
    </Modal>
  );
}
