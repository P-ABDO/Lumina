import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { useAuth, markIntentionalSignOut } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { supabase } from '../../lib/supabase';

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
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
    <rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>
  </svg>
);

const themeIcons = { light: <SunIcon />, dark: <MoonIcon />, system: <SystemIcon /> };

export function Navbar() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAr = i18n.language.startsWith('ar');

  const toggleLang = () => {
    const next = i18n.language.startsWith('ar') ? 'en' : 'ar';
    void i18n.changeLanguage(next);
    localStorage.setItem('lumina-lang', next);
  };

  const handleSignOut = () => {
    setMenuOpen(false);
    // 1. Mark as intentional so the "session expired" banner doesn't appear
    markIntentionalSignOut();
    // 2. Navigate away first so the ProfilePage redirect effect doesn't fire
    navigate('/', { replace: true });
    // 3. Actually sign out (async, fire-and-forget)
    void supabase.auth.signOut();
  };

  const isActive = (path: string) => location.pathname.startsWith(path);

  // Google avatar from user metadata
  const googleAvatar =
    (user?.user_metadata?.picture as string | undefined) ??
    (user?.user_metadata?.avatar_url as string | undefined) ??
    null;

  const avatarLetter = (
    (user?.user_metadata?.full_name as string | undefined) ??
    user?.email ??
    'U'
  )[0]?.toUpperCase() ?? 'U';

  return (
    <header
      className="sticky top-0 z-40 border-b"
      style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-line)' }}
    >
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        {/* Logo */}
        <Link
          to="/"
          className="flex items-center gap-1.5 font-display text-lg font-bold"
          style={{ color: 'var(--color-ink)' }}
        >
          <span style={{ color: 'var(--color-accent)' }}>✦</span>
          {isAr ? 'رُؤى' : 'Lumina'}
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-1 sm:flex">
          {user && (
            <>
              <Link
                to="/rooms"
                className="rounded-btn px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-70"
                style={{ color: isActive('/rooms') ? 'var(--color-accent)' : 'var(--color-ink)' }}
              >
                {t('nav.my_rooms')}
              </Link>
              <Link
                to="/profile"
                className="rounded-btn px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-70"
                style={{ color: isActive('/profile') ? 'var(--color-accent)' : 'var(--color-ink)' }}
              >
                {t('nav.profile')}
              </Link>
            </>
          )}
        </nav>

        {/* Right side actions */}
        <div className="flex items-center gap-1.5">
          {/* Theme toggle */}
          <button
            onClick={toggle}
            className="flex h-8 w-8 items-center justify-center rounded-btn border transition-opacity hover:opacity-70"
            style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
            title={t(`theme.${theme}`)}
          >
            {themeIcons[theme]}
          </button>

          {/* Language */}
          <button
            onClick={toggleLang}
            className="rounded-btn border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-70"
            style={{ borderColor: 'var(--color-line)', color: 'var(--color-muted)' }}
          >
            {t('switch_lang')}
          </button>

          {user ? (
            <>
              <div className="relative">
                {/* Avatar button */}
                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  className="relative h-8 w-8 overflow-hidden rounded-full text-sm font-bold text-white flex-shrink-0"
                  style={{ backgroundColor: 'var(--color-accent)' }}
                  aria-label="Account menu"
                >
                  {googleAvatar ? (
                    <img
                      src={googleAvatar}
                      alt={avatarLetter}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    avatarLetter
                  )}
                </button>

                {menuOpen && (
                  <>
                    {/* Backdrop — closes menu when clicking outside */}
                    <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />

                    {/* Dropdown */}
                    <div
                      className="absolute end-0 top-10 z-20 w-52 overflow-hidden rounded-card shadow-lg"
                      style={{
                        backgroundColor: 'var(--color-surface)',
                        border: '1px solid var(--color-line)',
                      }}
                    >
                      {/* Account header */}
                      <div
                        className="flex items-center gap-2 border-b px-4 py-3"
                        style={{ borderColor: 'var(--color-line)' }}
                      >
                        {googleAvatar ? (
                          <img
                            src={googleAvatar}
                            alt={avatarLetter}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-full object-cover flex-shrink-0"
                          />
                        ) : (
                          <div
                            className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white flex-shrink-0"
                            style={{ backgroundColor: 'var(--color-accent)' }}
                          >
                            {avatarLetter}
                          </div>
                        )}
                        <p className="text-xs font-medium truncate" style={{ color: 'var(--color-muted)' }}>
                          {user.email}
                        </p>
                      </div>

                      <div className="py-1">
                        {/* Mobile-only: My Rooms */}
                        <Link
                          to="/rooms"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 px-4 py-2 text-sm transition-opacity hover:opacity-70 sm:hidden"
                          style={{ color: 'var(--color-ink)' }}
                        >
                          {t('nav.my_rooms')}
                        </Link>
                        <Link
                          to="/profile"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 px-4 py-2 text-sm transition-opacity hover:opacity-70"
                          style={{ color: 'var(--color-ink)' }}
                        >
                          {t('nav.profile')}
                        </Link>
                        <Link
                          to="/room/create"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 px-4 py-2 text-sm transition-opacity hover:opacity-70"
                          style={{ color: 'var(--color-ink)' }}
                        >
                          {t('home.cta_create')}
                        </Link>
                        <div className="border-t my-1" style={{ borderColor: 'var(--color-line)' }} />
                        <button
                          onClick={handleSignOut}
                          className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-opacity hover:opacity-70"
                          style={{ color: 'var(--color-danger)' }}
                        >
                          {t('nav.sign_out')}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </>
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
      </div>
    </header>
  );
}
