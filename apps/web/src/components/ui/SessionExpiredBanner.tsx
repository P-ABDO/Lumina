/**
 * Shows a dismissible banner when the user's session expires
 * (typically caused by Supabase 429 rate limit on token refresh).
 */
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

type Props = { onDismiss: () => void };

export function SessionExpiredBanner({ onDismiss }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div
      className="fixed bottom-4 inset-x-4 z-50 mx-auto max-w-md rounded-card border p-4 shadow-lg"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-danger)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm" style={{ color: 'var(--color-ink)' }}>
          {t('auth.session_expired')}
        </p>
        <button
          onClick={onDismiss}
          className="shrink-0 text-xs transition-opacity hover:opacity-70"
          style={{ color: 'var(--color-muted)' }}
          aria-label="Dismiss"
        >
          ✕
        </button>
      </div>
      <button
        onClick={() => { onDismiss(); navigate('/auth'); }}
        className="mt-3 w-full rounded-btn py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        style={{ backgroundColor: 'var(--color-accent)' }}
      >
        {t('auth.sign_in')}
      </button>
    </div>
  );
}
