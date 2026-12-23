import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

type FooterLinksProps = {
  className?: string;
  bordered?: boolean;
};

/**
 * Subtle footer links to Privacy Policy and Terms of Service.
 */
export function FooterLinks({ className = '', bordered = false }: FooterLinksProps) {
  const { t } = useTranslation();

  return (
    <footer
      className={`flex flex-wrap items-center justify-center gap-4 text-xs ${bordered ? 'border-t' : ''} ${className}`}
      style={{
        color: 'var(--color-muted)',
        ...(bordered ? { borderColor: 'var(--color-line)' } : {}),
      }}
    >
      <Link to="/privacy" className="transition-opacity hover:opacity-80 hover:underline">
        {t('legal.privacy_title')}
      </Link>
      <span aria-hidden="true">·</span>
      <Link to="/terms" className="transition-opacity hover:opacity-80 hover:underline">
        {t('legal.terms_title')}
      </Link>
    </footer>
  );
}
