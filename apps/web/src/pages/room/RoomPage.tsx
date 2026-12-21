import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { copyToClipboard, shuffleArray } from '../../lib/utils';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { Spinner } from '../../components/ui/Spinner';
import { PageLayout } from '../../components/layout/PageLayout';
import { UploadSection } from '../../components/room/UploadSection';
import { MemberActionButtons } from '../../components/room/MemberActionButtons';

type Room = {
  id: string;
  title: string;
  code: string;
  status: string;
  host_id: string;
  photos_per_member: number;
  seconds_per_photo: number;
  created_at: string;
  max_audience: number;
};

type MemberProfile = {
  display_name: string;
};

type Member = {
  user_id: string;
  role: string;
  status: string;
  locked: boolean;
  out_round: number | null;
  profiles: MemberProfile | null;
};

const statusVariant: Record<string, 'default' | 'accent' | 'success' | 'danger'> = {
  collecting: 'accent',
  ready: 'accent',
  live: 'success',
  finished: 'default',
  paused: 'default',
  cancelled: 'danger',
};

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [myMember, setMyMember] = useState<Member | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [locking, setLocking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [memberError, setMemberError] = useState('');

  const fetchData = useCallback(async () => {
    if (!id || !user) return;
    const [{ data: roomData }, { data: membersData }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', id).single(),
      supabase
        .from('room_members')
        .select('user_id, role, status, locked, out_round, profiles(display_name)')
        .eq('room_id', id)
        .eq('status', 'joined'),
    ]);
    if (!roomData) { navigate('/rooms'); return; }
    setRoom(roomData as Room);
    const mems = (membersData ?? []) as unknown as Member[];
    const mine = mems.find((m) => m.user_id === user.id) ?? null;
    if (!mine) {
      navigate('/rooms', { replace: true });
      return;
    }
    setMembers(mems);
    setMyMember(mine);
    setLoading(false);
  }, [id, user, navigate]);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Realtime
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`room-state-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_state', filter: `room_id=eq.${id}` }, () => { void fetchData(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${id}` }, () => { void fetchData(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${id}` }, () => { void fetchData(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [id, fetchData]);

  const copyInvite = () => {
    if (!room) return;
    const url = `${window.location.origin}/join/${room.code}`;
    void copyToClipboard(url).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const lockPhotos = async () => {
    if (!user || !id) return;
    setLocking(true);
    await supabase.from('room_members').update({ locked: true }).eq('room_id', id).eq('user_id', user.id);
    await fetchData();
    setLocking(false);
  };

  const startContest = async () => {
    if (!room) return;
    setStarting(true);
    setStartError('');

    try {
      // Recompute contestants from current members state (safe inside async)
      const currentContestants = members.filter((m) => m.role !== 'audience');

      // 1. Collect all photos in this room (from all contestants)
      const { data: photoRows, error: photoErr } = await supabase
        .from('photos')
        .select('id')
        .eq('room_id', room.id);

      if (photoErr) throw new Error(`Photos fetch failed: ${photoErr.message}`);
      if (!photoRows || photoRows.length === 0) throw new Error('No photos found in this room.');

      // 2. Create round 1
      const { data: roundRow, error: roundErr } = await supabase
        .from('rounds')
        .insert({
          room_id: room.id,
          number: 1,
          phase: 'voting',
          contestants_in: currentContestants.length,
          qualifiers_out: Math.max(1, Math.ceil(currentContestants.length / 2)),
          started_at: new Date().toISOString(),
        })
        .select('id')
        .single();

      if (roundErr) throw new Error(`Round creation failed: ${roundErr.message}`);
      if (!roundRow) throw new Error('Round was not created.');

      // 3. Fisher-Yates shuffle — truly random, no sort bias
      const arr = shuffleArray(photoRows);
      const roundItems = arr.map((p, i) => ({
        round_id: roundRow.id,
        photo_id: p.id,
        position: i,
      }));

      const { error: itemsErr } = await supabase.from('round_items').insert(roundItems);
      if (itemsErr) throw new Error(`Round items failed: ${itemsErr.message}`);

      // 4. Update room_state
      const { error: stateErr } = await supabase.from('room_state').upsert({
        room_id: room.id,
        phase: 'voting',
        round_no: 1,
        item_pos: 0,
        paused: false,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'room_id' });
      if (stateErr) throw new Error(`State update failed: ${stateErr.message}`);

      // 5. Set room to live
      const { error: roomErr } = await supabase
        .from('rooms')
        .update({ status: 'live' })
        .eq('id', room.id);
      if (roomErr) throw new Error(`Room update failed: ${roomErr.message}`);

      await fetchData();
    } catch (err: unknown) {
      setStartError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setStarting(false);
    }
  };

  const deleteRoom = async () => {
    if (!room) return;
    setDeleting(true);
    const { error } = await supabase.from('rooms').delete().eq('id', room.id);
    if (error) {
      setDeleting(false);
      setShowDeleteConfirm(false);
      return;
    }
    navigate('/rooms', { replace: true });
  };

  const leaveRoom = async () => {
    if (!user || !id) return;
    setLeaving(true);
    await supabase
      .from('room_members')
      .update({ status: 'left' })
      .eq('room_id', id)
      .eq('user_id', user.id);
    navigate('/rooms', { replace: true });
  };

  if (authLoading || loading) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8 text-accent" />
        </div>
      </PageLayout>
    );
  }

  if (!room || !myMember) {
    return (
      <PageLayout>
        <div className="py-20 text-center" style={{ color: 'var(--color-muted)' }}>
          {t('room.not_found')}
        </div>
      </PageLayout>
    );
  }

  const isHost = room.host_id === user?.id;
  const contestants = members.filter((m) => m.role !== 'audience');
  const allLocked = contestants.length >= 1 && contestants.every((m) => m.locked);
  const lockedCount = contestants.filter((m) => m.locked).length;

  // Expiry: 7 days from creation
  const expiresAt = room.created_at
    ? new Date(new Date(room.created_at).getTime() + 7 * 24 * 60 * 60 * 1000)
    : null;
  const daysLeft = expiresAt
    ? Math.ceil((expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;
  const isExpired = daysLeft !== null && daysLeft <= 0;

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        {/* Expired banner */}
        {isExpired && (
          <div
            className="mb-4 rounded-btn border p-3 text-sm text-center"
            style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
          >
            {t('room.expired')}
          </div>
        )}

        {/* Header */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
              {room.title}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm" style={{ color: 'var(--color-muted)' }}>
                {room.code}
              </span>
              <Badge variant={statusVariant[room.status] ?? 'default'}>
                {t(`room.status.${room.status}`)}
              </Badge>
              {daysLeft !== null && daysLeft > 0 && (
                <span className="text-xs" style={{ color: daysLeft <= 2 ? 'var(--color-danger)' : 'var(--color-muted)' }}>
                  {t('room.expires_in', { n: daysLeft })}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={copyInvite}>
              {copied ? `✓ ${t('create.copied')}` : t('room.copy_invite')}
            </Button>
            {/* Leave button — non-host members */}
            {!isHost && (
              <Button
                variant="ghost"
                size="sm"
                loading={leaving}
                onClick={() => { void leaveRoom(); }}
                style={{ color: 'var(--color-danger)' }}
              >
                {t('room.leave')}
              </Button>
            )}
            {/* Delete button — host only */}
            {isHost && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowDeleteConfirm(true)}
                style={{ color: 'var(--color-danger)' }}
              >
                {t('room.delete')}
              </Button>
            )}
          </div>
        </div>

        {/* Delete confirmation dialog */}
        {showDeleteConfirm && (
          <Card className="mb-4" style={{ borderColor: 'var(--color-danger)' }}>
            <p className="mb-4 text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
              {t('room.delete_confirm')}
            </p>
            <div className="flex gap-3">
              <Button
                variant="ghost"
                size="sm"
                className="flex-1"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
              >
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                loading={deleting}
                onClick={() => { void deleteRoom(); }}
                style={{ backgroundColor: 'var(--color-danger)' }}
              >
                {t('room.delete_confirm_btn')}
              </Button>
            </div>
          </Card>
        )}

        {/* Members */}
        <Card className="mb-4">
          <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
            {t('room.members')} ({members.length})
          </h2>
          {memberError && (
            <div
              className="mb-3 rounded-btn border p-2.5 text-xs"
              style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
            >
              {memberError}
            </div>
          )}
          <div className="flex flex-col gap-2">
            {members.map((m) => (
              <div
                key={m.user_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-btn px-3 py-2"
                style={{ backgroundColor: 'var(--color-canvas)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium" style={{ color: 'var(--color-ink)' }}>
                    {m.profiles?.display_name ?? t('room.unknown')}
                    {m.user_id === user?.id && (
                      <span className="ms-1 text-xs" style={{ color: 'var(--color-muted)' }}>(you)</span>
                    )}
                  </span>
                  {room.host_id === m.user_id && <Badge variant="accent">{t('room.host')}</Badge>}
                  {m.role === 'audience' && <Badge>{t('room.audience')}</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {m.role !== 'audience' && (
                    m.locked
                      ? <Badge variant="success">✓ {t('room.locked')}</Badge>
                      : <Badge>{t('room.uploading')}</Badge>
                  )}
                  {isHost && m.user_id !== room.host_id && (
                    <MemberActionButtons
                      roomId={room.id}
                      targetUserId={m.user_id}
                      role={m.role}
                      onDone={fetchData}
                      onError={setMemberError}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Upload (collecting phase) */}
        {room.status === 'collecting' && myMember.role !== 'audience' && (
          <div className="mb-4">
            <UploadSection
              roomId={room.id}
              userId={user!.id}
              photosPerMember={room.photos_per_member}
              locked={myMember.locked}
              onLock={lockPhotos}
              locking={locking}
            />
          </div>
        )}

        {/* Host controls */}
        {isHost && room.status === 'collecting' && (
          <Card className="mb-4">
            <h3 className="mb-3 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('room.host_controls')}
            </h3>
            <div
              className="mb-4 rounded-btn p-3 text-sm"
              style={{ backgroundColor: 'var(--color-canvas)', color: 'var(--color-muted)' }}
            >
              {lockedCount} / {contestants.length} {t('room.contestants_locked')}
            </div>
            {startError && (
              <div
                className="mb-3 rounded-btn border p-3 text-xs"
                style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
              >
                {startError}
              </div>
            )}
            <Button
              className="w-full"
              size="lg"
              disabled={!allLocked || starting}
              loading={starting}
              onClick={() => { void startContest(); }}
            >
              {t('room.start_contest')}
            </Button>
            {!allLocked && (
              <p className="mt-2 text-center text-xs" style={{ color: 'var(--color-muted)' }}>
                {t('room.waiting_for_locks')}
              </p>
            )}
          </Card>
        )}

        {/* Live */}
        {room.status === 'live' && (
          <Card className="text-center">
            <h3 className="mb-2 text-lg font-bold" style={{ color: 'var(--color-ink)' }}>
              {t('room.contest_live')}
            </h3>
            <p className="mb-4 text-sm" style={{ color: 'var(--color-muted)' }}>
              {t('room.contest_live_body')}
            </p>
            <Button onClick={() => navigate(`/room/${room.id}/vote`)} className="w-full" size="lg">
              {t('room.go_vote')} &rarr;
            </Button>
          </Card>
        )}

        {/* Finished */}
        {room.status === 'finished' && (
          <Card className="text-center">
            <h3 className="text-lg font-bold" style={{ color: 'var(--color-ink)' }}>
              {t('room.contest_finished')}
            </h3>
            <Button
              onClick={() => navigate(`/room/${room.id}/results`)}
              className="mt-4 w-full"
              size="lg"
            >
              {t('room.view_results')} &rarr;
            </Button>
          </Card>
        )}
      </div>
    </PageLayout>
  );
}
