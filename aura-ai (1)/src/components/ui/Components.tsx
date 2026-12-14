import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Loader2, X } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 disabled:opacity-50 disabled:pointer-events-none cursor-pointer select-none active:scale-[0.98]';

  const variants = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600',
    secondary:
      'bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-800',
    ghost:
      'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white',
    danger: 'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500',
  };

  // Ensure touch-friendly >=44px height on mobile for md/lg and comfortable tap zone on sm
  const sizes = {
    sm: 'min-h-[40px] md:min-h-0 md:h-8 px-3 text-xs',
    md: 'min-h-[44px] md:min-h-0 md:h-10 px-4 text-sm',
    lg: 'min-h-[46px] md:h-11 px-5 text-sm',
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  allowPasswordToggle?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, allowPasswordToggle, type = 'text', className = '', id, ...props }, ref) => {
    const [showPassword, setShowPassword] = useState(false);
    const inputId = id || (label ? label.toLowerCase().replace(/[^a-z0-9]+/g, '-') : undefined);
    const actualType = allowPasswordToggle ? (showPassword ? 'text' : 'password') : type;

    return (
      <div className="space-y-1.5 min-w-0">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            {label}
          </label>
        )}
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            type={actualType}
            className={`w-full h-11 md:h-10 rounded-lg border bg-white dark:bg-slate-900 px-3.5 text-base md:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              error
                ? 'border-red-400 dark:border-red-500'
                : 'border-slate-200 dark:border-slate-700 focus-visible:border-indigo-500'
            } ${allowPasswordToggle ? 'pr-11' : ''} ${className}`}
            {...props}
          />
          {allowPasswordToggle && (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
        </div>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {!error && hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const startY = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  useEffect(() => {
    if (!open) {
      setDragOffset(0);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs animate-aura-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={dragOffset > 0 ? { transform: `translate3d(0, ${dragOffset}px, 0)` } : undefined}
        className="relative z-10 w-full md:max-w-lg rounded-t-2xl md:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col max-h-[90dvh] animate-aura-sheet-up transition-transform"
      >
        {/* Mobile Swipe Handle */}
        <div
          className="md:hidden pt-2.5 pb-1 flex justify-center touch-none cursor-grab"
          onTouchStart={(e) => {
            startY.current = e.touches[0].clientY;
          }}
          onTouchMove={(e) => {
            if (startY.current === null) return;
            const diff = e.touches[0].clientY - startY.current;
            if (diff > 0) setDragOffset(Math.min(diff, 160));
          }}
          onTouchEnd={() => {
            if (dragOffset > 70) onClose();
            setDragOffset(0);
            startY.current = null;
          }}
        >
          <span className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="flex items-center justify-between px-5 md:px-6 py-3.5 md:py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h3 className="font-display text-base md:text-lg font-semibold text-slate-900 dark:text-white truncate pr-3">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-10 w-10 md:h-8 md:w-8 -mr-1.5 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 md:p-6 overflow-y-auto pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:pb-6">
          {children}
        </div>
      </div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const startY = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  useEffect(() => {
    if (!open) {
      setDragOffset(0);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4">
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs animate-aura-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={dragOffset > 0 ? { transform: `translate3d(0, ${dragOffset}px, 0)` } : undefined}
        className="relative z-10 w-full md:max-w-lg rounded-t-2xl md:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col max-h-[88dvh] animate-aura-sheet-up"
      >
        <div
          className="pt-2.5 pb-1 flex justify-center md:hidden touch-none"
          onTouchStart={(e) => {
            startY.current = e.touches[0].clientY;
          }}
          onTouchMove={(e) => {
            if (startY.current === null) return;
            const diff = e.touches[0].clientY - startY.current;
            if (diff > 0) setDragOffset(Math.min(diff, 180));
          }}
          onTouchEnd={() => {
            if (dragOffset > 75) onClose();
            setDragOffset(0);
            startY.current = null;
          }}
        >
          <span className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {headerAction}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="h-10 w-10 md:h-8 md:w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4">
          {children}
        </div>
      </div>
    </div>
  );
}

export function AuraOrb({
  size = 'md',
  thinking = false,
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  thinking?: boolean;
  className?: string;
}) {
  const dims =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-14 w-14' : 'h-10 w-10';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${dims} ${className}`}
      aria-hidden="true"
    >
      {thinking && (
        <span className="absolute inset-0 rounded-full border-2 border-indigo-400/70 dark:border-indigo-300/60 animate-aura-ring" />
      )}
      <div
        className={`relative h-full w-full rounded-full overflow-hidden border border-indigo-400/40 bg-gradient-to-br from-indigo-500 via-indigo-600 to-slate-900 shadow-sm flex items-center justify-center ${
          thinking ? 'animate-aura-orb' : ''
        }`}
      >
        <svg viewBox="0 0 32 32" className="h-[62%] w-[62%] text-white" fill="none">
          <circle cx="16" cy="16" r="10" stroke="currentColor" strokeWidth="2.1" strokeOpacity="0.9" />
          <circle cx="16" cy="16" r="3.6" fill="currentColor" />
        </svg>
      </div>
    </div>
  );
}

export function CollapsibleSection({
  title,
  subtitle,
  action,
  defaultOpen = true,
  collapsibleOnMobile = true,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  defaultOpen?: boolean;
  collapsibleOnMobile?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [mobileOpen, setMobileOpen] = useState(defaultOpen);

  return (
    <section
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${className}`}
    >
      <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        {collapsibleOnMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            className="md:hidden flex-1 min-w-0 min-h-[36px] flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
              )}
            </div>
            <ChevronDown
              className={`h-4 w-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                mobileOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        ) : null}

        <div className={`${collapsibleOnMobile ? 'hidden md:block' : 'block'} min-w-0`}>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
          )}
        </div>

        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className={collapsibleOnMobile && !mobileOpen ? 'hidden md:block' : 'block'}>
        {children}
      </div>
    </section>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="h-8 w-8 rounded-lg bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center shadow-xs shrink-0">
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      </div>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            AURA AI
          </span>
          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tracking-wide">
            PERSONAL ASSISTANT
          </span>
        </div>
      )}
    </div>
  );
}
