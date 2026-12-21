import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { useAuth, markIntentionalSignOut } from '../hooks/useAuth';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { PageLayout } from '../components/layout/PageLayout';

type Stats = {
  rooms_hosted: number;
  contests_entered: number;
  contests_finished: number;
  wins: number;
  total_votes_received: number;
  avg_photo_score: number | null;
};

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div
      className="flex flex-col items-center rounded-card p-4 text-center"
      style={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-line)' }}
    >
      <span className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>{value}</span>
      <span className="mt-0.5 text-xs" style={{ color: 'var(--color-muted)' }}>{label}</span>
    </div>
  );
}

export default function ProfilePage() {
  const { t } = useTranslation();
  const { user, loading: authLoading, sessionExpired } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState<Stats | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [loading, setLoading] = useState(true);
  const [signOutLoading, setSignOutLoading] = useState(false);
  const [error, setError] = useState('');

  // Prevent concurrent or repeated fetches for the same user
  const lastFetchedId = useRef<string | null>(null);

  // Redirect to auth ONLY when session is fully gone and it wasn't just expired
  // (sessionExpired case is handled by the banner, not a redirect)
  useEffect(() => {
    if (!authLoading && !user && !sessionExpired) {
      navigate('/auth?redirect=/profile', { replace: true });
    }
  }, [user, authLoading, sessionExpired, navigate]);

  // Fetch profile + stats — only when the user ID actually changes
  useEffect(() => {
    if (!user) return;
    if (lastFetchedId.current === user.id) return; // already fetched for this user
    lastFetchedId.current = user.id;

    setLoading(true);
    setError('');

    // Set avatar from Google metadata immediately (no DB round-trip needed)
    const googleAvatar =
      (user.user_metadata?.picture as string | undefined) ??
      (user.user_metadata?.avatar_url as string | undefined) ??
      null;
    setAvatarUrl(googleAvatar);

    void (async () => {
      try {
        // ── Profile row ──────────────────────────────────────────────────
        // maybeSingle() returns null (no error) when 0 rows — avoids 406
        const { data: profile, error: profileErr } = await supabase
          .from('profiles')
          .select('display_name')
          .eq('id', user.id)
          .maybeSingle();

        if (profileErr) {
          setError(profileErr.message);
        } else if (profile) {
          setDisplayName(profile.display_name ?? '');
        } else {
          // Row is missing — try to create it.
          // We use upsert with ignoreDuplicates so we never error on a race.
          const name =
            (user.user_metadata?.full_name as string | undefined) ??
            (user.user_metadata?.name as string | undefined) ??
            user.email?.split('@')[0] ??
            'User';

          await supabase.from('profiles').upsert(
            { id: user.id, display_name: name.slice(0, 40) || 'User', locale: 'en' },
            { onConflict: 'id', ignoreDuplicates: true }
          );

          // Re-read
          const { data: retried } = await supabase
            .from('profiles')
            .select('display_name')
            .eq('id', user.id)
            .maybeSingle();
          if (retried) setDisplayName(retried.display_name ?? '');
        }

        // ── Stats ────────────────────────────────────────────────────────
        const { data: statsRow } = await supabase
          .from('user_stats')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        if (statsRow) setStats(statsRow as Stats);
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.id]); // ← only re-run when the actual ID changes

  const saveDisplayName = async () => {
    if (!user || !displayName.trim()) return;
    setSavingName(true);
    await supabase
      .from('profiles')
      .update({ display_name: displayName.trim() })
      .eq('id', user.id);
    setSavingName(false);
    setEditingName(false);
  };

  const handleSignOut = () => {
    setSignOutLoading(true);
    markIntentionalSignOut();
    // Navigate first → ProfilePage unmounts → its redirect effect won't fire
    navigate('/', { replace: true });
    void supabase.auth.signOut();
  };

  // Loading state: auth initialising OR data loading
  if (authLoading || (user && loading)) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner
            className="h-8 w-8"
            style={{ color: 'var(--color-accent)' } as React.CSSProperties}
          />
        </div>
      </PageLayout>
    );
  }

  // No user after auth resolved — redirect effect fires shortly
  if (!user) return null;

  const winRate =
    stats && stats.contests_finished > 0
      ? Math.round((stats.wins / stats.contests_finished) * 100)
      : 0;

  const avatarLetter = (
    (user.user_metadata?.full_name as string | undefined) ??
    user.email ??
    'U'
  )[0]?.toUpperCase() ?? 'U';

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {t('profile.title')}
          </h1>
          <Button
            variant="ghost"
            size="sm"
            loading={signOutLoading}
            onClick={handleSignOut}
            style={{ color: 'var(--color-danger)' }}
          >
            {t('nav.sign_out')}
          </Button>
        </div>

        {/* Error */}
        {error && (
          <div
            className="mb-4 rounded-btn border p-3 text-sm"
            style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
          >
            {error}
          </div>
        )}

        {/* Identity card */}
        <Card className="mb-6">
          <div className="flex items-center gap-4">
            {/* Avatar */}
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName || 'Avatar'}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-full object-cover flex-shrink-0"
              />
            ) : (
              <div
                className="flex h-14 w-14 items-center justify-center rounded-full text-xl font-bold text-white flex-shrink-0"
                style={{ backgroundColor: 'var(--color-accent)' }}
              >
                {avatarLetter}
              </div>
            )}

            <div className="flex-1 overflow-hidden">
              {editingName ? (
                <div className="flex gap-2">
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="flex-1 rounded-btn border px-3 py-1.5 text-sm outline-none focus:ring-2"
                    style={{
                      borderColor: 'var(--color-accent)',
                      backgroundColor: 'var(--color-canvas)',
                      color: 'var(--color-ink)',
                    }}
                    autoFocus
                    maxLength={40}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveDisplayName();
                      if (e.key === 'Escape') setEditingName(false);
                    }}
                  />
                  <Button size="sm" loading={savingName} onClick={() => void saveDisplayName()}>
                    {t('common.save')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditingName(false)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-lg font-semibold" style={{ color: 'var(--color-ink)' }}>
                    {displayName || t('profile.no_name')}
                  </span>
                  <button
                    onClick={() => setEditingName(true)}
                    className="text-xs transition-opacity hover:opacity-70"
                    style={{ color: 'var(--color-muted)' }}
                  >
                    {t('profile.edit_name')}
                  </button>
                </div>
              )}
              <p className="mt-0.5 text-sm truncate" style={{ color: 'var(--color-muted)' }}>
                {user.email}
              </p>
            </div>
          </div>
        </Card>

        {/* Stats */}
        <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
          {t('profile.stats_title')}
        </h2>
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatCard label={t('profile.stat_wins')}     value={stats?.wins ?? 0} />
          <StatCard label={t('profile.stat_entered')}  value={stats?.contests_entered ?? 0} />
          <StatCard label={t('profile.stat_finished')} value={stats?.contests_finished ?? 0} />
          <StatCard label={t('profile.stat_hosted')}   value={stats?.rooms_hosted ?? 0} />
          <StatCard label={t('profile.stat_votes')}    value={stats?.total_votes_received ?? 0} />
          <StatCard
            label={t('profile.stat_avg')}
            value={stats?.avg_photo_score != null ? Number(stats.avg_photo_score).toFixed(1) : '—'}
          />
        </div>

        {/* Win rate bar */}
        {stats && stats.contests_finished > 0 && (
          <Card className="mb-6">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                {t('profile.win_rate')}
              </span>
              <span className="font-bold" style={{ color: 'var(--color-accent)' }}>{winRate}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-line)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${winRate}%`, backgroundColor: 'var(--color-accent)' }}
              />
            </div>
            <p className="mt-1 text-xs" style={{ color: 'var(--color-muted)' }}>
              {stats.wins} {t('profile.wins_out_of')} {stats.contests_finished} {t('profile.finished_contests')}
            </p>
          </Card>
        )}

        {/* Quick actions */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button onClick={() => navigate('/rooms')} variant="secondary" className="flex-1">
            {t('nav.my_rooms')}
          </Button>
          <Button onClick={() => navigate('/room/create')} className="flex-1">
            {t('home.cta_create')}
          </Button>
        </div>
      </div>
    </PageLayout>
  );
}
