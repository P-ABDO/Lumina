import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../hooks/useTheme';
import i18n from '../../i18n/config';
import { BrandLogo } from '../ui/BrandLogo';
import { Card } from '../ui/Card';

export type LegalSection = {
  heading: string;
  body: string;
};

type LegalPageLayoutProps = {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
  alternateLink: { to: string; label: string };
  children?: ReactNode;
};

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <circle cx="12" cy="12" r="5" />
    <line x1="12" y1="1" x2="12" y2="3" />
    <line x1="12" y1="21" x2="12" y2="23" />
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
    <line x1="1" y1="12" x2="3" y2="12" />
    <line x1="21" y1="12" x2="23" y2="12" />
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
  </svg>
);

const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

const SystemIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

const themeIcons = { light: <SunIcon />, dark: <MoonIcon />, system: <SystemIcon /> };

/**
 * Shared layout for public legal pages (/privacy and /terms) with theme and language toggles.
 */
export function LegalPageLayout({
  title,
  updated,
  intro,
  sections,
  alternateLink,
  children,
}: LegalPageLayoutProps) {
  const { t } = useTranslation();
  const { theme, toggle } = useTheme();
  const isAr = i18n.language.startsWith('ar');

  const toggleLang = () => {
    const next = isAr ? 'en' : 'ar';
    void i18n.changeLanguage(next);
    localStorage.setItem('lumina-lang', next);
  };

  return (
    <div className="flex min-h-dvh flex-col" style={{ backgroundColor: 'var(--color-canvas)' }}>
      <header
        className="sticky top-0 z-40 border-b"
        style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-line)' }}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link to="/" className="flex items-center">
            <BrandLogo size="sm" />
          </Link>
          <div className="flex items-center gap-2">
            <button
              onClick={toggle}
              className="flex h-8 w-8 items-center justify-center rounded-btn border transition-opacity hover:opacity-70"
              style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
              title={t(`theme.${theme}`)}
            >
              {themeIcons[theme]}
            </button>
            <button
              onClick={toggleLang}
              className="rounded-btn border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-70"
              style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
            >
              {t('switch_lang')}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <div className="mb-6">
          <Link
            to="/"
            className="text-sm transition-opacity hover:opacity-70"
            style={{ color: 'var(--color-muted)' }}
          >
            {isAr ? `${t('common.back')} \u2192` : `\u2190 ${t('common.back')}`}
          </Link>
          <h1 className="mt-3 font-display text-3xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {title}
          </h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
            {updated}
          </p>
        </div>

        <Card>
          <p className="mb-6 text-sm leading-relaxed" style={{ color: 'var(--color-ink)' }}>
            {intro}
          </p>
          <div className="flex flex-col gap-6">
            {sections.map((section) => (
              <section key={section.heading} className="border-t pt-5 first:border-t-0 first:pt-0" style={{ borderColor: 'var(--color-line)' }}>
                <h2 className="mb-2 text-base font-semibold" style={{ color: 'var(--color-ink)' }}>
                  {section.heading}
                </h2>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--color-muted)' }}>
                  {section.body}
                </p>
              </section>
            ))}
          </div>
          {children}
        </Card>

        <div className="mt-6 flex items-center justify-between text-xs" style={{ color: 'var(--color-muted)' }}>
          <Link to={alternateLink.to} className="hover:underline" style={{ color: 'var(--color-accent)' }}>
            {alternateLink.label}
          </Link>
          <Link to="/" className="hover:underline">
            {t('nav.home')}
          </Link>
        </div>
      </main>
    </div>
  );
}
