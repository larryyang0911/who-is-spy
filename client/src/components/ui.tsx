import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import { fx } from '../lib/feedback';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'guess';

const variants: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-accent-400 to-accent-600 text-white shadow-glow hover:brightness-110 active:brightness-95 disabled:from-ink-700 disabled:to-ink-700 disabled:text-soft-dim disabled:shadow-none',
  guess:
    'bg-gradient-to-b from-[#f0abfc] to-accent-500 text-white shadow-glow hover:brightness-110 disabled:from-ink-700 disabled:to-ink-700 disabled:text-soft-dim disabled:shadow-none',
  secondary:
    'border border-white/10 bg-white/[0.06] text-soft hover:bg-white/[0.1] active:bg-white/[0.08] disabled:text-soft-dim',
  ghost: 'text-soft-muted hover:bg-white/[0.06] hover:text-soft disabled:text-soft-dim',
  danger: 'border border-bad/30 bg-bad/10 text-bad hover:bg-bad/15',
};

export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  loading,
  block,
  className = '',
  children,
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
}) {
  const sizes = { sm: 'h-9 px-3 text-sm rounded-lg gap-1.5', md: 'h-12 px-5 rounded-xl gap-2', lg: 'h-14 px-6 text-[17px] rounded-2xl gap-2.5' };
  return (
    <button
      type="button"
      className={`inline-flex select-none items-center justify-center font-semibold tracking-wide transition duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${sizes[size]} ${variants[variant]} ${block ? 'w-full' : ''} ${className}`}
      {...rest}
      disabled={loading || rest.disabled}
      onClick={(e) => {
        fx.tap();
        onClick?.(e);
      }}
    >
      {loading ? <Spinner size={18} /> : icon ? <Icon name={icon} size={size === 'sm' ? 16 : 19} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className = '',
  badge,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; badge?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-soft-muted transition hover:bg-white/[0.07] hover:text-soft active:scale-95 ${className}`}
      {...rest}
    >
      <Icon name={icon} size={21} />
      {badge ? (
        <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-accent-500 px-1 text-[11px] font-bold leading-[18px] text-white">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" />
      <path d="M21 12a9 9 0 00-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  size = 'md',
}: {
  value: T;
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" className="flex w-full rounded-xl border border-white/[0.07] bg-ink-950/50 p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled || o.disabled}
            onClick={() => {
              fx.tap();
              onChange(o.value);
            }}
            className={`flex-1 rounded-lg px-3 font-medium transition ${size === 'sm' ? 'h-8 text-[13px]' : 'h-10 text-sm'} ${
              active ? 'bg-white/[0.1] text-soft shadow-sm' : 'text-soft-muted hover:text-soft'
            } disabled:opacity-40`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 py-2">
      <span>
        <span className="block text-[15px] text-soft">{label}</span>
        {hint && <span className="mt-0.5 block text-[13px] text-soft-dim">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => {
          fx.tap();
          onChange(!checked);
        }}
        className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition ${checked ? 'bg-accent-500' : 'bg-white/[0.12]'}`}
      >
        <span className={`absolute top-[3px] h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-[23px]' : 'left-[3px]'}`} />
      </button>
    </label>
  );
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  format = (v: number) => String(v),
  disabled,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2" aria-label={label}>
      <button
        type="button"
        aria-label={`減少${label}`}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-soft transition active:scale-95 disabled:opacity-30"
      >
        <Icon name="minus" size={18} />
      </button>
      <span className="tabular min-w-[72px] text-center text-[15px] font-semibold text-soft">{format(value)}</span>
      <button
        type="button"
        aria-label={`增加${label}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-soft transition active:scale-95 disabled:opacity-30"
      >
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

/** Bottom sheet on phones, centered dialog on tablets/desktop. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" style={{ top: 'var(--vv-top)', height: 'var(--app-height)' }}>
      <div className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="surface-strong relative flex max-h-[88%] w-full animate-sheet-up flex-col rounded-b-none outline-none sm:max-w-lg sm:animate-scale-in sm:rounded-b-2xl"
      >
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <h2 className="font-display text-lg font-semibold text-soft">{title}</h2>
          <IconButton icon="close" label="關閉" onClick={onClose} className="-mr-2" />
        </div>
        <div className="scroll-area px-5 pb-safe-2">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' }) {
  const tones = {
    neutral: 'bg-white/[0.07] text-soft-muted',
    accent: 'bg-accent-500/15 text-accent-300',
    ok: 'bg-ok/10 text-ok',
    warn: 'bg-warn/10 text-warn',
    bad: 'bg-bad/10 text-bad',
  };
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-medium ${tones[tone]}`}>{children}</span>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-soft-dim">{children}</h3>
      {right}
    </div>
  );
}
