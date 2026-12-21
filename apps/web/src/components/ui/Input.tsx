import { type InputHTMLAttributes, forwardRef } from 'react';
import { clsx } from 'clsx';

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
  hint?: string;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className, id, ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-');
    return (
      <div className="flex flex-col gap-1">
        {label && (
          <label
            htmlFor={inputId}
            className="text-sm font-medium"
            style={{ color: 'var(--color-ink)' }}
          >
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={clsx(
            'w-full rounded-btn border px-3 py-2.5 text-sm outline-none transition-colors',
            'placeholder:opacity-50',
            error
              ? 'border-red-400 ring-2 ring-red-200'
              : 'focus:ring-2',
            className
          )}
          style={{
            backgroundColor: 'var(--color-canvas)',
            color: 'var(--color-ink)',
            borderColor: error ? 'var(--color-danger)' : 'var(--color-line)',
          }}
          {...props}
        />
        {error && (
          <p className="text-xs" style={{ color: 'var(--color-danger)' }}>
            {error}
          </p>
        )}
        {hint && !error && (
          <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
            {hint}
          </p>
        )}
      </div>
    );
  }
);
Input.displayName = 'Input';
