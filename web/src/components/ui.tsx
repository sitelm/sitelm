import React from 'react';
import { X } from 'lucide-react';

export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="inline-block shrink-0 select-none"
      aria-hidden="true"
    >
      <rect width="100" height="100" rx="22.5" className="fill-accent" />
      <path
        fill="#FFFFFF"
        d="M 28 14 L 66 14 L 66 29 L 34 29 L 34 42 L 72 42 C 77.5 42 82 46.5 82 52 L 82 70 C 82 75.5 77.5 80 72 80 L 34 80 L 18 90 L 18 65 L 66 65 L 66 56 L 28 56 C 22.5 56 18 51.5 18 46 L 18 24 C 18 18.5 22.5 14 28 14 Z"
      />
      <path fill="#93C5FD" d="M 70 14 L 82 26 L 70 26 Z" />
    </svg>
  );
}

export function Button({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'danger-soft' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-1.5 font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
  const sizes = {
    sm: 'text-xs px-2.5 py-1.5',
    md: 'text-[13px] px-3.5 py-2',
    lg: 'text-[13px] px-4 py-2.5',
  }[size];
  const variants = {
    primary: 'bg-accent text-white hover:opacity-90',
    secondary: 'bg-surface text-fg border border-border hover:bg-subtle',
    danger: 'bg-danger text-white hover:opacity-90',
    'danger-soft': 'bg-danger-bg text-danger hover:opacity-90',
    ghost: 'text-fg-secondary hover:bg-subtle hover:text-fg',
  }[variant];
  return (
    <button className={`${base} ${sizes} ${variants} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';
  className?: string;
}) {
  const styles = {
    neutral: 'bg-subtle text-fg-secondary border border-border-subtle',
    accent: 'bg-accent-soft text-accent-text border border-accent-border',
    ok: 'bg-ok-bg text-ok border border-transparent',
    warn: 'bg-warn-bg text-warn border border-transparent',
    danger: 'bg-danger-bg text-danger border border-transparent',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles} ${className}`}>
      {children}
    </span>
  );
}

export function StatusPill({
  label,
  tone = 'ok',
}: {
  label: string;
  tone?: 'ok' | 'accent' | 'warn' | 'danger' | 'neutral';
}) {
  const styles = {
    ok: 'bg-ok-bg text-ok',
    accent: 'bg-accent-soft text-accent-text',
    warn: 'bg-warn-bg text-warn',
    danger: 'bg-danger-bg text-danger',
    neutral: 'bg-subtle text-fg-secondary',
  }[tone];
  const dot = {
    ok: 'bg-ok',
    accent: 'bg-accent-text',
    warn: 'bg-warn',
    danger: 'bg-danger',
    neutral: 'bg-fg-muted',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export function Panel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-surface border border-border rounded-[10px] ${className}`}>{children}</div>;
}

export function Input({
  label,
  helper,
  error,
  className = '',
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; helper?: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && <label className="text-xs font-medium text-fg">{label}</label>}
      <input
        className={`h-10 w-full rounded-lg border bg-surface px-3 text-[13px] text-fg placeholder:text-fg-muted ${
          error ? 'border-danger border-2' : 'border-border'
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p className="text-xs font-medium text-danger">{error}</p>
      ) : helper ? (
        <p className="text-xs text-fg-muted">{helper}</p>
      ) : null}
    </div>
  );
}

export function Textarea({
  label,
  helper,
  className = '',
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; helper?: string }) {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && <label className="text-xs font-medium text-fg">{label}</label>}
      <textarea
        className={`w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-fg placeholder:text-fg-muted leading-relaxed ${className}`}
        {...rest}
      />
      {helper && <p className="text-xs text-fg-muted">{helper}</p>}
    </div>
  );
}

export function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-fg">{title}</div>
        <div className="text-xs text-fg-secondary">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer flex items-center ${
          checked ? 'bg-accent justify-end' : 'bg-border-strong justify-start'
        }`}
      >
        <span className="w-4 h-4 rounded-full bg-white block" />
      </button>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className={`w-full ${maxWidth} bg-surface border border-border rounded-xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-fg">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-fg-muted hover:text-fg p-1 rounded-md cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  tag,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  tag?: string;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <Panel className="p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[260px]">
      {tag && <Badge tone="neutral">{tag}</Badge>}
      <div className="w-12 h-12 rounded-xl bg-subtle text-accent-text flex items-center justify-center">{icon}</div>
      <h3 className="text-[17px] font-semibold text-fg">{title}</h3>
      <p className="text-[13px] text-fg-secondary max-w-md leading-relaxed">{description}</p>
      {children && <div className="flex flex-wrap gap-2 mt-1 justify-center">{children}</div>}
    </Panel>
  );
}

export function CitationPill({ number, title, url }: { number: number; title: string; url?: string }) {
  const inner = (
    <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium bg-accent-soft text-accent-text border border-accent-border">
      <strong className="font-bold">[{number}]</strong> {title}
    </span>
  );
  if (url && !url.startsWith('#')) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="hover:opacity-80">
        {inner}
      </a>
    );
  }
  return inner;
}
