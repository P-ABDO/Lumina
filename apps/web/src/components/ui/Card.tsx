import { type ReactNode } from 'react';
import { clsx } from 'clsx';

type CardProps = {
  children: ReactNode;
  className?: string;
  padding?: 'sm' | 'md' | 'lg';
  style?: React.CSSProperties;
};

const paddingMap = { sm: 'p-4', md: 'p-6', lg: 'p-8' } as const;

export function Card({ children, className, padding = 'md', style }: CardProps) {
  return (
    <div
      className={clsx('rounded-card shadow-sm', paddingMap[padding], className)}
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-line)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
