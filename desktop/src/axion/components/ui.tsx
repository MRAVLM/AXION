import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "outline" | "danger";
type ButtonSize = "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  children?: ReactNode;
}

export function Button({ variant = "secondary", size = "md", icon: Icon, children, className, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx("btn", `btn-${variant}`, `btn-${size}`, !children && "btn-icon-only", className)} {...rest}>
      {Icon && <Icon size={size === "sm" ? 14 : 15} strokeWidth={1.9} aria-hidden />}
      {children && <span>{children}</span>}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  tone?: "default" | "accent" | "danger";
  active?: boolean;
  size?: number;
}

export function IconButton({ icon: Icon, label, tone = "default", active, size = 16, className, type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx("icon-btn", tone === "accent" && "accent", tone === "danger" && "danger", active && "active", className)}
      {...rest}
    >
      <Icon size={size} strokeWidth={1.9} aria-hidden />
    </button>
  );
}

export function Badge({ tone = "neutral", children, title }: { tone?: "neutral" | "accent" | "success" | "warning" | "error" | "info" | "violet"; children: ReactNode; title?: string }) {
  return (
    <span className={cx("badge", `badge-${tone}`)} title={title}>
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, description, disabled }: ToggleProps) {
  return (
    <label className={cx("toggle-row", disabled && "disabled")}>
      <span className="toggle-copy">
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={cx("toggle", checked && "on")}
        onClick={() => onChange(!checked)}
      >
        <span className="toggle-thumb" />
      </button>
    </label>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  options: Array<{ value: T; label: string; icon?: LucideIcon }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}

export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => {
        const Icon = option.icon;
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            className={cx("segmented-item", selected && "active")}
            onClick={() => onChange(option.value)}
          >
            {Icon && <Icon size={14} strokeWidth={1.9} aria-hidden />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}

export function Field({ label, hint, children, htmlFor }: FieldProps) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  message: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, message, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon size={22} strokeWidth={1.6} aria-hidden /></div>
      <h3>{title}</h3>
      <p>{message}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

interface SectionHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function SectionHeader({ title, description, actions }: SectionHeaderProps) {
  return (
    <header className="section-header">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </header>
  );
}

export function Notice({ tone = "info", children, icon: Icon }: { tone?: "info" | "warning" | "error" | "success"; children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className={cx("notice", `notice-${tone}`)} role={tone === "error" ? "alert" : "note"}>
      {Icon && <Icon size={15} strokeWidth={1.9} aria-hidden />}
      <div>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- custom Select (glassy, no native dropdown)
interface SelectOption { value: string; label: string; }
interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  icon?: LucideIcon;
  className?: string;
}
export function Select({ value, options, onChange, ariaLabel, icon: Icon, className }: SelectProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className={cx("ax-select", open && "open", className)} ref={ref}>
      <button
        type="button"
        className="ax-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        {Icon && <Icon size={15} aria-hidden />}
        <span className="ax-select-value">{selected?.label}</span>
        <span className="ax-select-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <ul className="ax-select-menu" role="listbox" aria-label={ariaLabel}>
          {options.map((opt) => (
            <li key={opt.value}>
              <button
                type="button"
                role="option"
                aria-selected={opt.value === value}
                className={cx("ax-select-option", opt.value === value && "selected")}
                onClick={() => { onChange(opt.value); setOpen(false); }}
              >
                {opt.label}
                {opt.value === value && <span className="ax-select-check" aria-hidden>✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Tooltip (custom, replaces native title)
interface TooltipProps { label: string; children: ReactNode; }
export function Tooltip({ label, children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  return (
    <span className="ax-tooltip-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
      {children}
      {open && <span className="ax-tooltip" role="tooltip">{label}</span>}
    </span>
  );
}