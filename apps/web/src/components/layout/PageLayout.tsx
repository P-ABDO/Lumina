import { type ReactNode } from 'react';
import { Navbar } from './Navbar';

type PageLayoutProps = {
  children: ReactNode;
  hideNav?: boolean;
  centered?: boolean;
};

export function PageLayout({ children, hideNav = false, centered = false }: PageLayoutProps) {
  return (
    <div className="min-h-dvh" style={{ backgroundColor: 'var(--color-canvas)' }}>
      {!hideNav && <Navbar />}
      <main
        className={
          centered
            ? 'flex min-h-[calc(100dvh-56px)] flex-col items-center justify-center px-4'
            : 'mx-auto max-w-5xl px-4 py-8'
        }
      >
        {children}
      </main>
    </div>
  );
}
