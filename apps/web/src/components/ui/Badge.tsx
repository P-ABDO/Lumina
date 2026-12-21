import { type ReactNode } from 'react';
import { clsx } from 'clsx';

type BadgeVariant = 'default' | 'success' | 'danger' | 'accent';

type BadgeProps = {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
};

const styles: Record<BadgeVariant, React.CSSProperties> = {
  default: { backgroundColor: 'var(--color-line)', color: 'var(--color-muted)' },
  success: { backgroundColor: 'rgba(79,138,107,0.15)', color: 'var(--color-success)' },
  danger:  { backgroundColor: 'rgba(192,80,59,0.15)',  color: 'var(--color-danger)'  },
  accent:  { backgroundColor: 'rgba(217,149,43,0.15)', color: 'var(--color-accent)'  },
};

export function Badge({ children, variant = 'default', className }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        className
      )}
      style={styles[variant]}
    >
      {children}
    </span>
  );
}
