/**
 * /auth/callback
 *
 * Landing page after Google OAuth redirect.
 * Supabase's `detectSessionInUrl: true` automatically picks up
 * the access_token / code fragment and stores the session.
 *
 * STALE URL FIX: If the URL hash contains an already-expired token
 * (expires_at is in the past), we clear the hash immediately and
 * redirect to /auth instead of letting the app spin with a broken session.
 */
import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

const OAUTH_REDIRECT_KEY = 'lumina_oauth_redirect';

export default function AuthCallbackPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Resolve target from query param, fallback to sessionStorage, then /rooms
  const savedRedirect = (() => {
    try {
      return sessionStorage.getItem(OAUTH_REDIRECT_KEY);
    } catch {
      return null;
    }
  })();
  const redirect = searchParams.get('redirect') ?? savedRedirect ?? '/rooms';

  // ── 1. Surface OAuth errors & reject stale OAuth tokens ──────────────────
  useEffect(() => {
    const hash = window.location.hash;
    const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

    const oauthError = searchParams.get('error') ?? hashParams.get('error');
    const oauthErrorDesc =
      searchParams.get('error_description') ?? hashParams.get('error_description');

    if (oauthError || oauthErrorDesc) {
      window.history.replaceState(null, '', window.location.pathname);
      const q = new URLSearchParams();
      if (oauthError) q.set('error', oauthError);
      if (oauthErrorDesc) q.set('error_description', oauthErrorDesc);
      navigate(`/auth?${q.toString()}`, { replace: true });
      return;
    }

    if (!hash.includes('access_token')) return;

    try {
      const expiresAt = hashParams.get('expires_at');
      if (expiresAt) {
        const expiry = parseInt(expiresAt, 10);
        const nowSecs = Math.floor(Date.now() / 1000);
        // If token expired more than 60s ago, treat as stale
        if (expiry < nowSecs - 60) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          navigate('/auth?error=link_expired', { replace: true });
        }
      }
    } catch {
      // Malformed hash — just let the normal flow handle it
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // only on mount

  // ── 2. After auth is resolved, forward the user ──────────────────────────
  useEffect(() => {
    if (!loading) {
      if (user) {
        try {
          sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
        } catch {
          // Ignore
        }
        navigate(redirect, { replace: true });
      } else {
        navigate('/auth', { replace: true });
      }
    }
  }, [user, loading, navigate, redirect]);

  return (
    <div
      className="flex min-h-dvh items-center justify-center"
      style={{ backgroundColor: 'var(--color-canvas)' }}
    >
      <svg
        className="h-8 w-8 animate-spin"
        viewBox="0 0 24 24"
        fill="none"
        style={{ color: 'var(--color-accent)' }}
      >
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
    </div>
  );
}
