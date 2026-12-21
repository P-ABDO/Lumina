import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import i18n from '../i18n/config';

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

/* ── Feature data (no emojis) ───────────────────────────────── */
const features = [
  { key: 'anonymous' },
  { key: 'live' },
  { key: 'best' },
] as const;

export default function HomePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [joinErr, setJoinErr] = useState('');

  const isAr = i18n.language.startsWith('ar');

  const toggleLang = () => {
    const next = isAr ? 'en' : 'ar';
    void i18n.changeLanguage(next);
    localStorage.setItem('lumina-lang', next);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinErr('');
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    const { data } = await supabase.from('rooms').select('id').eq('code', code).single();
    if (data) navigate(`/join/${code}`);
    else setJoinErr(t('rooms.code_not_found'));
  };

  return (
    <div className="min-h-dvh" style={{ backgroundColor: 'var(--color-canvas)' }}>
      {/* Top bar */}
      <header className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        {/* Logo */}
        <span className="font-display text-lg font-bold" style={{ color: 'var(--color-ink)' }}>
          <span style={{ color: 'var(--color-accent)' }}>✦</span>{' '}
          {isAr ? 'رُؤى' : 'Lumina'}
        </span>

        <div className="flex items-center gap-2">
          {/* Theme toggle */}
          <button
            onClick={toggle}
            className="flex h-8 w-8 items-center justify-center rounded-btn border transition-opacity hover:opacity-70"
            style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
            title={t(`theme.${theme}`)}
          >
            {themeIcons[theme]}
          </button>

          {/* Language toggle */}
          <button
            onClick={toggleLang}
            className="rounded-btn border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-70"
            style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
          >
            {t('switch_lang')}
          </button>

          {user ? (
            <Link
              to="/rooms"
              className="rounded-btn px-3 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--color-accent)' }}
            >
              {t('nav.my_rooms')}
            </Link>
          ) : (
            <Link
              to="/auth"
              className="rounded-btn px-3 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--color-accent)' }}
            >
              {t('nav.sign_in')}
            </Link>
          )}
        </div>
      </header>

      {/* Hero */}
      <main className="flex flex-col items-center px-4 py-20 text-center">
        <h1 className="mb-4 font-display text-5xl font-bold" style={{ color: 'var(--color-ink)' }}>
          {t('home.hero_title')}
        </h1>
        <p className="mb-10 max-w-md text-lg" style={{ color: 'var(--color-muted)' }}>
          {t('home.hero_body')}
        </p>

        <div className="flex w-full max-w-sm flex-col gap-3">
          <Link
            to={user ? '/room/create' : '/auth'}
            className="w-full rounded-btn py-3 text-center text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--color-accent)' }}
          >
            {t('home.cta_create')}
          </Link>

          <form onSubmit={handleJoin} className="flex gap-2">
            <input
              value={joinCode}
              onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setJoinErr(''); }}
              placeholder={t('home.join_placeholder')}
              maxLength={8}
              className="flex-1 rounded-btn border px-3 py-2 font-mono text-sm uppercase outline-none focus:ring-2"
              style={{
                borderColor: joinErr ? 'var(--color-danger)' : 'var(--color-line)',
                backgroundColor: 'var(--color-canvas)',
                color: 'var(--color-ink)',
              }}
            />
            <button
              type="submit"
              className="rounded-btn border px-4 py-2 text-sm font-medium transition-opacity hover:opacity-80"
              style={{ borderColor: 'var(--color-accent)', color: 'var(--color-accent)' }}
            >
              {t('home.cta_join')}
            </button>
          </form>
          {joinErr && (
            <p className="text-xs" style={{ color: 'var(--color-danger)', textAlign: 'start' }}>{joinErr}</p>
          )}
        </div>

        {/* Feature cards */}
        <div className="mt-20 grid w-full max-w-3xl gap-4 sm:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.key}
              className="rounded-card p-5 text-start"
              style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
            >
              <h3 className="mb-1 font-semibold" style={{ color: 'var(--color-ink)' }}>
                {t(`home.feature_${f.key}_title`)}
              </h3>
              <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
                {t(`home.feature_${f.key}_body`)}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
