import { type ReactNode } from 'react';
import { Navbar } from './Navbar';
import { FooterLinks } from './FooterLinks';

type PageLayoutProps = {
  children: ReactNode;
  hideNav?: boolean;
  centered?: boolean;
};

export function PageLayout({ children, hideNav = false, centered = false }: PageLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col" style={{ backgroundColor: 'var(--color-canvas)' }}>
      {!hideNav && <Navbar />}
      <main
        className={
          centered
            ? 'flex flex-1 flex-col items-center justify-center px-4 py-8'
            : 'mx-auto w-full max-w-5xl flex-1 px-4 py-8'
        }
      >
        {children}
      </main>
      {!hideNav && <FooterLinks bordered className="px-4 py-5" />}
    </div>
  );
}
