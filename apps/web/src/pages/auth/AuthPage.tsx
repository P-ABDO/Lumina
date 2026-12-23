import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { PageLayout } from '../../components/layout/PageLayout';

type Mode = 'signin' | 'signup';

/* ── Theme icons ─────────────────────────────────────────────── */
const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <circle cx="12" cy="12" r="5"/>
    <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
    <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
  </svg>
);
const MoonIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
  </svg>
);
const SystemIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <rect x="2" y="3" width="20" height="14" rx="2"/>
    <line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
  </svg>
);
const themeIcons = { light: <SunIcon />, dark: <MoonIcon />, system: <SystemIcon /> };

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
  </svg>
);

/* ── Component ───────────────────────────────────────────────── */
export default function AuthPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading } = useAuth();
  const { theme, toggle } = useTheme();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const redirect = searchParams.get('redirect') ?? '/rooms';
  const isAr = i18n.language.startsWith('ar');

  // Show OAuth callback errors if redirected back with ?error=... or ?error_description=...
  useEffect(() => {
    const errDesc = searchParams.get('error_description');
    const errCode = searchParams.get('error');
    if (errDesc) {
      setError(errDesc);
    } else if (errCode === 'link_expired') {
      setError(t('auth.session_expired'));
    } else if (errCode) {
      setError(errCode);
    }
  }, [searchParams, t]);

  useEffect(() => {
    if (!loading && user) navigate(redirect, { replace: true });
  }, [user, loading, navigate, redirect]);

  /* ── Sign In ── */
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    setSubmitting(false);
    if (err) {
      setError(
        err.message.includes('Invalid login')
          ? t('auth.invalid_credentials')
          : err.message
      );
    } else {
      navigate(redirect, { replace: true });
    }
  };

  /* ── Sign Up ── */
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || displayName.trim().length < 2) {
      setError(t('auth.name_required'));
      return;
    }
    setSubmitting(true);
    setError('');

    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { full_name: displayName.trim() },
        // No emailRedirectTo → Supabase sends confirmation email with 6-digit code
      },
    });

    setSubmitting(false);

    if (err) {
      setError(err.message);
      return;
    }

    // If email confirmation is required, Supabase returns user but no session
    if (data.session) {
      navigate(redirect, { replace: true });
    } else {
      setSuccessMsg(t('auth.check_email_confirm'));
      setMode('signin');
    }
  };

  /* ── Google OAuth ── */
  const signInWithGoogle = async () => {
    setGoogleLoading(true);
    setError('');

    // Keep post-login destination in sessionStorage so `redirectTo` has NO query
    // string and cleanly matches exact entries in Supabase Redirect URLs allowlist.
    try {
      sessionStorage.setItem('lumina_oauth_redirect', redirect);
    } catch {
      // Ignore storage errors
    }

    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { access_type: 'offline', prompt: 'consent' },
      },
    });
    if (err) {
      setError(err.message);
      setGoogleLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center" style={{ backgroundColor: 'var(--color-canvas)' }}>
        <svg className="h-8 w-8 animate-spin" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--color-accent)' }}>
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </div>
    );
  }

  return (
    <PageLayout hideNav centered>
      <div className="w-full max-w-sm">
        {/* Top bar: back + theme */}
        <div className="mb-6 flex items-center justify-between">
          <Link
            to="/"
            className="text-sm transition-opacity hover:opacity-70"
            style={{ color: 'var(--color-muted)' }}
          >
            {isAr ? 'رجوع \u2190' : '\u2190 ' + t('common.back')}
          </Link>
          <button
            onClick={toggle}
            className="flex h-8 w-8 items-center justify-center rounded-btn border transition-opacity hover:opacity-70"
            style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
            title={t(`theme.${theme}`)}
          >
            {themeIcons[theme]}
          </button>
        </div>

        {/* Logo */}
        <div className="mb-8 text-center">
          <Link to="/" className="inline-flex items-center justify-center">
            <BrandLogo size="lg" />
          </Link>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-muted)' }}>
            {t('auth.subtitle')}
          </p>
        </div>

        {/* Mode tabs */}
        <div
          className="mb-4 flex rounded-btn p-1"
          style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
        >
          {(['signin', 'signup'] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => { setMode(m); setError(''); setSuccessMsg(''); }}
              className="flex-1 rounded-btn py-1.5 text-sm font-medium transition-all"
              style={{
                backgroundColor: mode === m ? 'var(--color-accent)' : 'transparent',
                color: mode === m ? 'white' : 'var(--color-muted)',
              }}
            >
              {m === 'signin' ? t('auth.sign_in') : t('auth.sign_up')}
            </button>
          ))}
        </div>

        <Card>
          {/* Success message */}
          {successMsg && (
            <div
              className="mb-4 rounded-btn p-3 text-sm"
              style={{ backgroundColor: 'rgba(79,138,107,0.1)', color: 'var(--color-success)', border: '1px solid var(--color-success)' }}
            >
              {successMsg}
            </div>
          )}

          <form
            onSubmit={mode === 'signin' ? handleSignIn : handleSignUp}
            className="flex flex-col gap-4"
          >
            {/* Display name (signup only) */}
            {mode === 'signup' && (
              <Input
                label={t('auth.display_name_label')}
                type="text"
                placeholder={t('auth.display_name_placeholder')}
                value={displayName}
                onChange={(e) => { setDisplayName(e.target.value); setError(''); }}
                autoFocus
                required
                minLength={2}
                maxLength={40}
              />
            )}

            <Input
              label={t('auth.email_label')}
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(''); }}
              autoFocus={mode === 'signin'}
              required
              autoComplete="email"
            />

            <Input
              label={t('auth.password_label')}
              type="password"
              placeholder={mode === 'signup' ? t('auth.password_placeholder_new') : t('auth.password_placeholder')}
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(''); }}
              required
              minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />

            {error && (
              <div
                className="rounded-btn p-3 text-sm"
                style={{ backgroundColor: 'rgba(192,80,59,0.08)', color: 'var(--color-danger)', border: '1px solid var(--color-danger)' }}
              >
                {error}
              </div>
            )}

            <Button type="submit" loading={submitting} className="w-full" size="lg">
              {mode === 'signin' ? t('auth.sign_in') : t('auth.create_account')}
            </Button>

            {/* Divider */}
            <div className="flex items-center gap-3">
              <div className="flex-1 border-t" style={{ borderColor: 'var(--color-line)' }} />
              <span className="text-xs" style={{ color: 'var(--color-muted)' }}>{t('auth.or')}</span>
              <div className="flex-1 border-t" style={{ borderColor: 'var(--color-line)' }} />
            </div>

            {/* Google */}
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={googleLoading}
              className="flex w-full items-center justify-center gap-3 rounded-btn border py-2.5 text-sm font-medium transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ borderColor: 'var(--color-line)', color: 'var(--color-ink)' }}
            >
              {googleLoading ? (
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              ) : (
                <GoogleIcon />
              )}
              {t('auth.google')}
            </button>
          </form>
        </Card>

        <p className="mt-5 text-center text-xs" style={{ color: 'var(--color-muted)' }}>
          {t('legal.auth_notice')}{' '}
          <Link to="/terms" className="hover:underline" style={{ color: 'var(--color-accent)' }}>
            {t('legal.terms_title')}
          </Link>{' '}
          {t('legal.and')}{' '}
          <Link to="/privacy" className="hover:underline" style={{ color: 'var(--color-accent)' }}>
            {t('legal.privacy_title')}
          </Link>
        </p>
      </div>
    </PageLayout>
  );
}
