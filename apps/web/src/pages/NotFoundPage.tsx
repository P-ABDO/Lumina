import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';

export default function NotFoundPage() {
  const { t } = useTranslation();
  const { user } = useAuth();

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 text-center"
      style={{ backgroundColor: 'var(--color-canvas)' }}>
      <div className="text-6xl">🌑</div>
      <div>
        <h1 className="text-5xl font-bold" style={{ color: 'var(--color-ink)' }}>404</h1>
        <p className="mt-2 text-lg" style={{ color: 'var(--color-muted)' }}>
          {t('common.error')}
        </p>
      </div>
      <div className="flex gap-3">
        <Link
          to="/"
          className="rounded-btn border px-4 py-2 text-sm font-medium transition-opacity hover:opacity-70"
          style={{ borderColor: 'var(--color-line)', color: 'var(--color-ink)' }}
        >
          ← {t('common.back')}
        </Link>
        {user && (
          <Link
            to="/rooms"
            className="rounded-btn px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--color-accent)' }}
          >
            {t('nav.my_rooms')}
          </Link>
        )}
      </div>
    </div>
  );
}
