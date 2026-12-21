import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { PageLayout } from '../../components/layout/PageLayout';

type RoomInfo = {
  id: string;
  title: string;
  photos_per_member: number;
  max_audience: number;
  status: string;
};

type JoinRole = 'contestant' | 'audience';

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [audienceCount, setAudienceCount] = useState(0);
  const [joining, setJoining] = useState<JoinRole | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const lookupRoom = useCallback(async () => {
    const normalised = (code ?? '').toUpperCase().trim();
    if (!normalised) {
      setError(t('rooms.code_not_found'));
      setLoading(false);
      return;
    }

    // Always refresh the JWT before querying so PostgREST sees
    // the "authenticated" role. Without this, stale/unset tokens
    // cause the "rooms: authenticated can read" policy to miss.
    await supabase.auth.refreshSession().catch(() => null);

    const { data, error: err } = await supabase
      .from('rooms')
      .select('id, title, photos_per_member, max_audience, status')
      .eq('code', normalised)
      .maybeSingle();

    if (err || !data) {
      setError(t('rooms.code_not_found'));
      setLoading(false);
      return;
    }

    setRoom(data as RoomInfo);

    // Count current audience members for capacity display
    const { count } = await supabase
      .from('room_members')
      .select('*', { count: 'exact', head: true })
      .eq('room_id', data.id)
      .eq('role', 'audience')
      .eq('status', 'joined');

    setAudienceCount(count ?? 0);
    setLoading(false);
  }, [code, t]);

  useEffect(() => {
    if (authLoading) return;

    // ── KEY FIX: Never query as anon ──────────────────────────────────────
    // The rooms RLS policy is "TO authenticated", so an anon query always
    // returns nothing → "Room not found" for non-logged-in users.
    // Redirect to auth immediately; after login they come back via ?redirect.
    if (!user) {
      navigate(`/auth?redirect=/join/${code ?? ''}`, { replace: true });
      return;
    }

    void lookupRoom();
  }, [authLoading, user, navigate, code, lookupRoom]);

  const handleJoin = async (role: JoinRole) => {
    if (!user || !room) return;
    setJoining(role);

    // Refresh token before writing
    await supabase.auth.refreshSession().catch(() => null);

    // Check if already a member
    const { data: existing } = await supabase
      .from('room_members')
      .select('status, role')
      .eq('room_id', room.id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (existing) {
      navigate(`/room/${room.id}`);
      return;
    }

    // Client-side capacity pre-check for better UX
    if (role === 'audience') {
      if (room.max_audience === 0) {
        setError(t('join.no_audience_allowed'));
        setJoining(null);
        return;
      }
      if (audienceCount >= room.max_audience) {
        setError(t('join.audience_full'));
        setJoining(null);
        return;
      }
    }

    const { error: err } = await supabase.from('room_members').insert({
      room_id: room.id,
      user_id: user.id,
      role,
      status: 'joined',
      joined_at: new Date().toISOString(),
    });

    if (err) {
      // Translate common RLS errors into user-friendly messages
      if (err.message.includes('row-level security') || err.code === '42501') {
        setError(role === 'audience' ? t('join.audience_full') : t('join.contestant_blocked'));
      } else {
        setError(err.message);
      }
      setJoining(null);
    } else {
      navigate(`/room/${room.id}`);
    }
  };

  if (authLoading || loading) {
    return (
      <PageLayout hideNav centered>
        <Spinner className="h-8 w-8 text-accent" />
      </PageLayout>
    );
  }

  const audienceAvailable = room && room.max_audience > 0 && audienceCount < room.max_audience;
  const isLive = room?.status !== 'collecting';

  return (
    <PageLayout hideNav centered>
      <div className="w-full max-w-sm">
        <div
          className="mb-6 text-center font-display text-2xl font-bold"
          style={{ color: 'var(--color-ink)' }}
        >
          <span style={{ color: 'var(--color-accent)' }}>✦</span> Lumina
        </div>

        {error ? (
          <Card className="text-center">
            <div className="mb-3">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                className="mx-auto h-10 w-10" style={{ color: 'var(--color-danger)' }}>
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            </div>
            <p className="mb-4" style={{ color: 'var(--color-muted)' }}>{error}</p>
            <div className="flex flex-col gap-2">
              <Button onClick={() => { setError(''); void lookupRoom(); }} variant="secondary">
                {t('common.retry')}
              </Button>
              <Button onClick={() => navigate('/rooms')} variant="ghost">
                {t('common.back')}
              </Button>
            </div>
          </Card>
        ) : room ? (
          <Card>
            {/* Room info */}
            <div className="mb-6 text-center">
              <div className="mb-3">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
                  className="mx-auto h-10 w-10" style={{ color: 'var(--color-accent)' }}>
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </div>
              <h2 className="text-xl font-bold" style={{ color: 'var(--color-ink)' }}>
                {room.title}
              </h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--color-muted)' }}>
                {t('join.photos_each', { n: room.photos_per_member })}
              </p>
            </div>

            {/* Join options */}
            <div className="flex flex-col gap-3">
              {!isLive && (
                /* Contestant join — only while collecting */
                <Button
                  onClick={() => { void handleJoin('contestant'); }}
                  loading={joining === 'contestant'}
                  disabled={joining !== null}
                  className="w-full"
                  size="lg"
                >
                  {t('join.join_btn')}
                </Button>
              )}

              {isLive && (
                <p className="mb-2 text-center text-sm" style={{ color: 'var(--color-muted)' }}>
                  {t('join.already_started')}
                </p>
              )}

              {/* Audience join */}
              {room.max_audience > 0 ? (
                <Button
                  variant="secondary"
                  onClick={() => { void handleJoin('audience'); }}
                  loading={joining === 'audience'}
                  disabled={joining !== null || !audienceAvailable}
                  className="w-full"
                >
                  {audienceAvailable
                    ? `${t('join.watch_anyway')} (${audienceCount}/${room.max_audience})`
                    : t('join.audience_full')}
                </Button>
              ) : (
                /* max_audience = 0 means host disabled audience */
                !isLive && (
                  <p className="text-center text-xs" style={{ color: 'var(--color-muted)' }}>
                    {t('join.no_audience_allowed')}
                  </p>
                )
              )}
            </div>
          </Card>
        ) : null}
      </div>
    </PageLayout>
  );
}
