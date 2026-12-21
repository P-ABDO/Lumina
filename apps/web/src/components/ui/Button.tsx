import { type ButtonHTMLAttributes, type ReactNode } from 'react';
import { clsx } from 'clsx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  children: ReactNode;
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  children,
  className,
  disabled,
  style,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-btn font-medium transition-all focus-visible:outline-2 disabled:opacity-50 disabled:cursor-not-allowed';

  const sizes: Record<Size, string> = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-6 py-3 text-base',
  };

  const variants: Record<Variant, React.CSSProperties> = {
    primary: { backgroundColor: 'var(--color-accent)', color: 'white' },
    secondary: { border: '1px solid var(--color-accent)', color: 'var(--color-accent)', backgroundColor: 'transparent' },
    ghost: { color: 'var(--color-muted)', backgroundColor: 'transparent' },
    danger: { backgroundColor: 'var(--color-danger)', color: 'white' },
  };

  return (
    <button
      className={clsx(base, sizes[size], className)}
      style={{ ...variants[variant], ...style }}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      )}
      {children}
    </button>
  );
}
