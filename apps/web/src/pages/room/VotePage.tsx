import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
import { shuffleArray } from '../../lib/utils';
import { tallyRoundResults, type RoomMemberRow } from '../../lib/roomActions';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Spinner } from '../../components/ui/Spinner';
import { PageLayout } from '../../components/layout/PageLayout';
import { HostParticipantsSection } from '../../components/room/HostParticipantsSection';

/* ── Types ───────────────────────────────────────────────────── */
type Room = {
  id: string;
  title: string;
  code: string;
  status: string;
  host_id: string;
  photos_per_member: number;
};

type RoundItem = {
  position: number;
  photo_id: string;
  photos: { storage_path: string } | null;
  signedUrl?: string | undefined;
};

type Round = {
  id: string;
  number: number;
  phase: string;
  contestants_in: number;
  qualifiers_out: number;
};

type Vote = {
  photo_id: string;
  score: number;
};

/* ── Component ───────────────────────────────────────────────── */
export default function VotePage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const userId = user?.id ?? null;

  const [room, setRoom] = useState<Room | null>(null);
  const [round, setRound] = useState<Round | null>(null);
  const [members, setMembers] = useState<RoomMemberRow[]>([]);
  const [items, setItems] = useState<RoundItem[]>([]);
  const [myVotes, setMyVotes] = useState<Map<string, number>>(new Map());
  const [myPhotoIds, setMyPhotoIds] = useState<Set<string>>(new Set());
  const [currentPos, setCurrentPos] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [hostBusy, setHostBusy] = useState(false);
  const [hostError, setHostError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Cache signed URLs across Realtime refreshes & coalesce concurrent fetches
  const signedUrlCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightRef = useRef(false);
  const pendingRefetchRef = useRef(false);

  const signItemsWithCache = useCallback(async (raw: RoundItem[]): Promise<RoundItem[]> => {
    const cache = signedUrlCacheRef.current;
    const missingPaths = raw
      .map((it) => it.photos?.storage_path ?? '')
      .filter((p) => p && !cache.has(p));

    if (missingPaths.length > 0) {
      const { data } = await supabase.storage
        .from('photos')
        .createSignedUrls(missingPaths, 3600);

      (data ?? []).forEach((entry) => {
        if (entry.signedUrl && entry.path != null) {
          cache.set(entry.path, entry.signedUrl);
        }
      });
    }

    return raw.map((it) => {
      const signed = it.photos?.storage_path ? cache.get(it.photos.storage_path) : undefined;
      return signed != null ? { ...it, signedUrl: signed } : { ...it };
    });
  }, []);

  /* ── Fetch current round + items ── */
  const fetchData = useCallback(async () => {
    if (!id || !userId) return;

    if (inFlightRef.current) {
      pendingRefetchRef.current = true;
      return;
    }
    inFlightRef.current = true;

    try {
      const [{ data: roomData }, { data: membersData }] = await Promise.all([
        supabase.from('rooms').select('id, title, code, status, host_id, photos_per_member').eq('id', id).single(),
        supabase
          .from('room_members')
          .select('user_id, role, status, locked, out_round, profiles(display_name)')
          .eq('room_id', id)
          .eq('status', 'joined'),
      ]);

      if (!roomData) {
        navigate('/rooms', { replace: true });
        return;
      }

      const mems = (membersData ?? []) as unknown as RoomMemberRow[];
      if (!mems.some((m) => m.user_id === userId)) {
        navigate('/rooms', { replace: true });
        return;
      }
      setMembers(mems);

      if (roomData.status === 'finished') {
        navigate(`/room/${id}/results`);
        return;
      }
      if (roomData.status !== 'live') {
        navigate(`/room/${id}`);
        return;
      }

      setRoom(roomData as Room);

      // Get active round
      const { data: roundData } = await supabase
        .from('rounds')
        .select('id, number, phase, contestants_in, qualifiers_out')
        .eq('room_id', id)
        .order('number', { ascending: false })
        .limit(1)
        .single();

      if (!roundData) { setLoading(false); return; }
      setRound(roundData as Round);

      // Fetch round items, user's votes, and user's own photo IDs in parallel
      const [{ data: itemsData }, { data: votesData }, { data: myPhotos }] = await Promise.all([
        supabase
          .from('round_items')
          .select('position, photo_id, photos(storage_path)')
          .eq('round_id', roundData.id)
          .order('position', { ascending: true }),
        supabase
          .from('votes')
          .select('photo_id, score')
          .eq('round_id', roundData.id)
          .eq('voter_id', userId),
        supabase
          .from('photo_owners')
          .select('photo_id')
          .eq('owner_id', userId),
      ]);

      const rawItems = (itemsData ?? []) as unknown as RoundItem[];
      const signedItemsList = await signItemsWithCache(rawItems);
      setItems(signedItemsList);
      setCurrentPos((pos) => Math.min(pos, Math.max(0, signedItemsList.length - 1)));

      const votesMap = new Map<string, number>();
      (votesData ?? []).forEach((v: Vote) => votesMap.set(v.photo_id, v.score));
      setMyVotes(votesMap);

      const mySet = new Set<string>((myPhotos ?? []).map((p: { photo_id: string }) => p.photo_id));
      setMyPhotoIds(mySet);

      setLoading(false);
    } finally {
      inFlightRef.current = false;
      if (pendingRefetchRef.current) {
        pendingRefetchRef.current = false;
        void fetchData();
      }
    }
  }, [id, userId, navigate, signItemsWithCache]);

  useEffect(() => {
    if (!authLoading && !userId) navigate('/auth');
  }, [userId, authLoading, navigate]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Realtime: watch room_state, room_members, and rooms for phase/participant changes
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`vote-state-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_state', filter: `room_id=eq.${id}` }, () => {
        void fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${id}` }, () => {
        void fetchData();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${id}` }, (payload) => {
        const updated = payload.new as { status: string };
        if (updated.status === 'finished') navigate(`/room/${id}/results`);
        else if (updated.status !== 'live') navigate(`/room/${id}`);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [id, fetchData, navigate]);

  const currentItem = items[currentPos];
  const canFullscreen = Boolean(currentItem && !myPhotoIds.has(currentItem.photo_id) && currentItem.signedUrl);

  // Close fullscreen if photo changes to own photo or missing
  useEffect(() => {
    if (!canFullscreen && isFullscreen) {
      setIsFullscreen(false);
    }
  }, [canFullscreen, isFullscreen]);

  // Keyboard shortcut: 'F' toggles fullscreen, 'Escape' exits fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        if (!canFullscreen) return;
        e.preventDefault();
        setIsFullscreen((prev) => !prev);
      } else if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canFullscreen, isFullscreen]);

  /* ── Cast vote ── */
  const castVote = async (photoId: string, score: number) => {
    if (!round || !userId || submitting) return;
    setSubmitting(true);

    const { error: voteErr } = await supabase.from('votes').upsert({
      round_id: round.id,
      photo_id: photoId,
      voter_id: userId,
      score,
    }, { onConflict: 'round_id,photo_id,voter_id' });

    if (!voteErr) {
      const updatedVotes = new Map(myVotes).set(photoId, score);
      setMyVotes(updatedVotes);

      // Auto-advance UI to next unvoted photo
      const nextPos = items.findIndex(
        (item, i) => i > currentPos && !updatedVotes.has(item.photo_id) && !myPhotoIds.has(item.photo_id),
      );
      if (nextPos !== -1) setCurrentPos(nextPos);

      // Check if ALL joined members have finished voting; if so, auto-advance round
      const { data: autoRes } = await supabase.rpc('try_auto_advance_round', {
        p_round_id: round.id,
      });

      const res = autoRes as { advanced?: boolean; finished?: boolean } | null;
      if (res?.advanced) {
        if (res.finished) {
          navigate(`/room/${id}/results`);
        } else {
          setCurrentPos(0);
          void fetchData();
        }
      }
    }

    setSubmitting(false);
  };

  /* ── Host: advance round manually ── */
  const advanceRound = async () => {
    if (!room || !round || hostBusy) return;
    setHostBusy(true);
    setHostError('');

    try {
      const tally = await tallyRoundResults(round.id);
      const qualifiers = new Set(tally.filter((r) => r.qualifies).map((r) => r.contestant_id));

      if (qualifiers.size <= 1) {
        await supabase.from('rooms').update({ status: 'finished' }).eq('id', room.id);
        navigate(`/room/${id}/results`);
        return;
      }

      const { data: ownerRows, error: ownerErr } = await supabase
        .from('photo_owners')
        .select('photo_id, owner_id')
        .in('photo_id', items.map((it) => it.photo_id));

      if (ownerErr) throw new Error(ownerErr.message);

      const photoOwner = new Map<string, string>();
      (ownerRows ?? []).forEach((o: { photo_id: string; owner_id: string }) => {
        photoOwner.set(o.photo_id, o.owner_id);
      });

      const qualifierPhotos = items
        .filter((it) => qualifiers.has(photoOwner.get(it.photo_id) ?? ''))
        .map((it) => it.photo_id);

      if (qualifierPhotos.length === 0) {
        await supabase.from('rooms').update({ status: 'finished' }).eq('id', room.id);
        navigate(`/room/${id}/results`);
        return;
      }

      const nextNumber = round.number + 1;
      const { data: newRound, error: roundErr } = await supabase
        .from('rounds')
        .insert({
          room_id: room.id,
          number: nextNumber,
          phase: 'voting',
          contestants_in: qualifiers.size,
          qualifiers_out: Math.max(1, Math.ceil(qualifiers.size / 2)),
          started_at: new Date().toISOString(),
        })
        .select('id')
        .single();

      if (roundErr || !newRound) throw new Error(roundErr?.message ?? 'Failed to create next round');

      const shuffled = shuffleArray(qualifierPhotos);
      const { error: itemsErr } = await supabase.from('round_items').insert(
        shuffled.map((photoId, i) => ({ round_id: newRound.id, photo_id: photoId, position: i })),
      );
      if (itemsErr) throw new Error(itemsErr.message);

      await supabase.from('room_state').update({
        phase: 'voting',
        round_no: nextNumber,
        item_pos: 0,
        updated_at: new Date().toISOString(),
      }).eq('room_id', room.id);

      setCurrentPos(0);
      await fetchData();
    } catch (err: unknown) {
      setHostError(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setHostBusy(false);
    }
  };

  const finishContest = async () => {
    if (!room || hostBusy) return;
    setHostBusy(true);
    setHostError('');
    try {
      if (round) {
        await tallyRoundResults(round.id);
      }
      await supabase.from('rooms').update({ status: 'finished' }).eq('id', room.id);
      navigate(`/room/${id}/results`);
    } catch (err: unknown) {
      setHostError(err instanceof Error ? err.message : t('common.error'));
      setHostBusy(false);
    }
  };

  /* ── Render ── */
  if (authLoading || loading) {
    return (
      <PageLayout>
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8 text-accent" />
        </div>
      </PageLayout>
    );
  }

  if (!room || !round) {
    return (
      <PageLayout>
        <div className="py-20 text-center" style={{ color: 'var(--color-muted)' }}>
          {t('vote.no_round')}
        </div>
      </PageLayout>
    );
  }

  const isHost = room.host_id === userId;
  const votedCount = items.filter(it => myVotes.has(it.photo_id)).length;
  const eligibleCount = items.filter(it => !myPhotoIds.has(it.photo_id)).length;
  const allVoted = votedCount >= eligibleCount;

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
              {room.title}
            </h1>
            <div className="mt-1 flex items-center gap-2 text-sm" style={{ color: 'var(--color-muted)' }}>
              <span>{t('vote.round_label', { n: round.number })}</span>
              <Badge variant="success">{t('room.status.live')}</Badge>
            </div>
          </div>
        </div>

        {/* Progress */}
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between text-sm" style={{ color: 'var(--color-muted)' }}>
            <span>{t('vote.progress', { voted: votedCount, total: eligibleCount })}</span>
            <span>{allVoted ? '✓ ' + t('vote.all_voted') : ''}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--color-surface)' }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: eligibleCount > 0 ? `${(votedCount / eligibleCount) * 100}%` : '0%',
                backgroundColor: 'var(--color-accent)',
              }}
            />
          </div>
        </div>

        {/* Photo nav pills */}
        <div className="mb-4 flex flex-wrap gap-2">
          {items.map((item, i) => {
            const isOwn = myPhotoIds.has(item.photo_id);
            const voted = myVotes.has(item.photo_id);
            return (
              <button
                key={item.photo_id}
                onClick={() => !isOwn && setCurrentPos(i)}
                disabled={isOwn}
                className="h-8 w-8 rounded-full text-xs font-bold transition-all"
                style={{
                  backgroundColor: isOwn
                    ? 'var(--color-surface)'
                    : voted
                      ? 'var(--color-accent)'
                      : currentPos === i
                        ? 'var(--color-ink)'
                        : 'var(--color-surface)',
                  color: (voted || currentPos === i) && !isOwn ? 'white' : 'var(--color-muted)',
                  opacity: isOwn ? 0.4 : 1,
                  cursor: isOwn ? 'not-allowed' : 'pointer',
                }}
              >
                {i + 1}
              </button>
            );
          })}
        </div>

        {/* Current photo */}
        {currentItem && (
          <Card className="mb-6 overflow-hidden p-0">
            {myPhotoIds.has(currentItem.photo_id) ? (
              <div
                className="flex h-64 items-center justify-center text-center"
                style={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-muted)' }}
              >
                <div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mx-auto mb-2 h-10 w-10" style={{ color: 'var(--color-muted)' }}>
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                  </svg>
                  <p className="text-sm">{t('vote.your_photo')}</p>
                </div>
              </div>
            ) : (
              <>
                {currentItem.signedUrl ? (
                  <div className="relative" style={{ backgroundColor: '#000' }}>
                    <img
                      src={currentItem.signedUrl}
                      alt={t('vote.photo_n', { n: currentPos + 1 })}
                      onClick={() => setIsFullscreen((prev) => !prev)}
                      className="w-full cursor-zoom-in object-contain select-none"
                      style={{ maxHeight: '60vh', backgroundColor: '#000' }}
                    />
                    <button
                      type="button"
                      onClick={() => setIsFullscreen(true)}
                      aria-label={t('vote.fullscreen')}
                      title={`${t('vote.fullscreen')} (F)`}
                      className="absolute end-3 top-3 flex h-9 w-9 items-center justify-center rounded-btn text-white transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                        <polyline points="15 3 21 3 21 9" />
                        <polyline points="9 21 3 21 3 15" />
                        <line x1="21" y1="3" x2="14" y2="10" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                      </svg>
                    </button>
                  </div>
                ) : (
                  <div className="flex h-64 items-center justify-center" style={{ backgroundColor: 'var(--color-surface)' }}>
                    <Spinner className="h-8 w-8" />
                  </div>
                )}

                {/* Score buttons */}
                <div className="p-4">
                  <p className="mb-3 text-center text-sm font-medium" style={{ color: 'var(--color-muted)' }}>
                    {t('vote.rate_prompt')}
                    {myVotes.has(currentItem.photo_id) && (
                      <span className="ms-2 font-bold" style={{ color: 'var(--color-accent)' }}>
                        → {myVotes.get(currentItem.photo_id)}/10
                      </span>
                    )}
                  </p>
                  <div className="grid grid-cols-10 gap-1">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(score => {
                      const selected = myVotes.get(currentItem.photo_id) === score;
                      return (
                        <button
                          key={score}
                          onClick={() => { void castVote(currentItem.photo_id, score); }}
                          disabled={submitting}
                          className="rounded-btn py-2 text-sm font-bold transition-all"
                          style={{
                            backgroundColor: selected ? 'var(--color-accent)' : 'var(--color-surface)',
                            color: selected ? 'white' : 'var(--color-ink)',
                            transform: selected ? 'scale(1.1)' : 'scale(1)',
                          }}
                        >
                          {score}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </Card>
        )}

        {/* Navigation */}
        <div className="mb-6 flex justify-between gap-3">
          <Button
            variant="secondary"
            onClick={() => setCurrentPos(p => Math.max(0, p - 1))}
            disabled={currentPos === 0}
          >
            ← {t('common.back')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => setCurrentPos(p => Math.min(items.length - 1, p + 1))}
            disabled={currentPos >= items.length - 1}
          >
            {t('vote.next_photo')} →
          </Button>
        </div>

        {/* Host controls */}
        {isHost && (
          <Card className="border-2" style={{ borderColor: 'var(--color-accent)' }}>
            <h3 className="mb-3 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('room.host_controls')}
            </h3>
            {hostError && (
              <div
                className="mb-3 rounded-btn border p-2.5 text-xs"
                style={{ borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
              >
                {hostError}
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" loading={hostBusy} disabled={hostBusy} onClick={() => { void advanceRound(); }}>
                {t('vote.host_next_round')}
              </Button>
              <Button variant="danger" loading={hostBusy} disabled={hostBusy} onClick={() => { void finishContest(); }}>
                {t('vote.host_finish')}
              </Button>
            </div>
            <p className="mt-2 text-xs" style={{ color: 'var(--color-muted)' }}>
              {t('vote.host_note')}
            </p>

            {members.some((m) => m.user_id !== room.host_id) && (
              <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--color-line)' }}>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-muted)' }}>
                  {t('room.manage_members')}
                </h4>
                <HostParticipantsSection
                  roomId={room.id}
                  hostId={room.host_id}
                  members={members}
                  error=""
                  onError={setHostError}
                  onDone={fetchData}
                />
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Fullscreen photo overlay */}
      {isFullscreen && currentItem?.signedUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setIsFullscreen(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/95 p-4"
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setIsFullscreen(false); }}
            aria-label={t('vote.exit_fullscreen')}
            title={`${t('vote.exit_fullscreen')} (F)`}
            className="absolute end-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-btn text-white transition-opacity hover:opacity-80"
            style={{ backgroundColor: 'rgba(255,255,255,0.15)' }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
              <polyline points="4 14 10 14 10 20" />
              <polyline points="20 10 14 10 14 4" />
              <line x1="14" y1="10" x2="21" y2="3" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </button>

          <img
            src={currentItem.signedUrl}
            alt={t('vote.photo_n', { n: currentPos + 1 })}
            onClick={(e) => { e.stopPropagation(); setIsFullscreen(false); }}
            className="max-h-[88dvh] max-w-full cursor-zoom-out object-contain select-none"
          />

          <p className="mt-3 text-xs text-white/70">
            {t('vote.fullscreen_hint')}
          </p>
        </div>
      )}
    </PageLayout>
  );
}
