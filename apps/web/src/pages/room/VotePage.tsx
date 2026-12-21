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
  seconds_per_photo: number;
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
async function signItems(raw: RoundItem[]): Promise<RoundItem[]> {
  const paths = raw
    .map((it) => it.photos?.storage_path ?? '')
    .filter(Boolean);
  if (paths.length === 0) return raw;

  const { data } = await supabase.storage
    .from('photos')
    .createSignedUrls(paths, 3600); // 1-hour expiry

  const urlMap = new Map<string, string>();
  (data ?? []).forEach((entry) => {
    if (entry.signedUrl && entry.path != null) urlMap.set(entry.path, entry.signedUrl);
  });

  return raw.map((it) => {
    const signed = it.photos?.storage_path
      ? urlMap.get(it.photos.storage_path)
      : undefined;
    // Only spread signedUrl when it has a value (exactOptionalPropertyTypes)
    return signed != null ? { ...it, signedUrl: signed } : { ...it };
  });
}

export default function VotePage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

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
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /* ── Fetch current round + items ── */
  const fetchData = useCallback(async () => {
    if (!id || !user) return;

    const [{ data: roomData }, { data: stateData }, { data: membersData }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', id).single(),
      supabase.from('room_state').select('*').eq('room_id', id).single(),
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
    if (!mems.some((m) => m.user_id === user.id)) {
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
      .select('*')
      .eq('room_id', id)
      .order('number', { ascending: false })
      .limit(1)
      .single();

    if (!roundData) { setLoading(false); return; }
    setRound(roundData as Round);

    // Set countdown from state
    if (stateData?.deadline_at) {
      setDeadline(new Date(stateData.deadline_at));
    }

    // Get items for this round
    const { data: itemsData } = await supabase
      .from('round_items')
      .select('position, photo_id, photos(storage_path)')
      .eq('round_id', roundData.id)
      .order('position', { ascending: true });

    const rawItems = (itemsData ?? []) as unknown as RoundItem[];
    // Generate signed URLs so private-bucket photos load correctly
    const signedItemsList = await signItems(rawItems);
    setItems(signedItemsList);
    setCurrentPos((pos) => Math.min(pos, Math.max(0, signedItemsList.length - 1)));

    // Get my existing votes for this round
    const { data: votesData } = await supabase
      .from('votes')
      .select('photo_id, score')
      .eq('round_id', roundData.id)
      .eq('voter_id', user.id);

    const votesMap = new Map<string, number>();
    (votesData ?? []).forEach((v: Vote) => votesMap.set(v.photo_id, v.score));
    setMyVotes(votesMap);

    // Get my own photo IDs (I can't vote on them)
    const { data: myPhotos } = await supabase
      .from('photo_owners')
      .select('photo_id')
      .eq('owner_id', user.id);

    const mySet = new Set<string>((myPhotos ?? []).map((p: { photo_id: string }) => p.photo_id));
    setMyPhotoIds(mySet);

    setLoading(false);
  }, [id, user, navigate]);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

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

  // Countdown timer
  useEffect(() => {
    if (!deadline) return;
    if (timerRef.current) clearInterval(timerRef.current);

    const tick = () => {
      const diff = Math.max(0, Math.floor((deadline.getTime() - Date.now()) / 1000));
      setTimeLeft(diff);
    };
    tick();
    timerRef.current = setInterval(tick, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [deadline]);

  /* ── Cast vote ── */
  const castVote = async (photoId: string, score: number) => {
    if (!round || !user || submitting) return;
    setSubmitting(true);
    // Upsert vote
    await supabase.from('votes').upsert({
      round_id: round.id,
      photo_id: photoId,
      voter_id: user.id,
      score,
    }, { onConflict: 'round_id,photo_id,voter_id' });

    setMyVotes(prev => new Map(prev).set(photoId, score));
    setSubmitting(false);

    // Auto-advance to next unvoted photo
    const nextPos = items.findIndex((item, i) => i > currentPos && !myVotes.has(item.photo_id) && !myPhotoIds.has(item.photo_id));
    if (nextPos !== -1) setCurrentPos(nextPos);
  };

  /* ── Host: advance round ── */
  const advanceRound = async () => {
    if (!room || !round || hostBusy) return;
    setHostBusy(true);
    setHostError('');

    try {
      // 1. Server-side tally across ALL voters (single source of truth)
      const tally = await tallyRoundResults(round.id);
      const qualifiers = new Set(tally.filter((r) => r.qualifies).map((r) => r.contestant_id));

      // If 1 or fewer qualifiers remain, contest is complete
      if (qualifiers.size <= 1) {
        await supabase.from('rooms').update({ status: 'finished' }).eq('id', room.id);
        navigate(`/room/${id}/results`);
        return;
      }

      // 2. Get remaining photos belonging to qualifiers only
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

      // 3. Create next round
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

      // 4. Fisher-Yates shuffle & insert round_items
      const shuffled = shuffleArray(qualifierPhotos);
      const { error: itemsErr } = await supabase.from('round_items').insert(
        shuffled.map((photoId, i) => ({ round_id: newRound.id, photo_id: photoId, position: i })),
      );
      if (itemsErr) throw new Error(itemsErr.message);

      // 5. Update room_state
      await supabase.from('room_state').update({
        phase: 'voting',
        round_no: nextNumber,
        item_pos: 0,
        updated_at: new Date().toISOString(),
      }).eq('room_id', room.id);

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

  const isHost = room.host_id === user?.id;
  const currentItem = items[currentPos];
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
          {timeLeft !== null && (
            <div
              className="rounded-btn px-4 py-2 text-center font-mono text-2xl font-bold"
              style={{
                backgroundColor: timeLeft <= 10 ? 'var(--color-danger)' : 'var(--color-surface)',
                color: timeLeft <= 10 ? 'white' : 'var(--color-ink)',
              }}
            >
              {String(Math.floor(timeLeft / 60)).padStart(2, '0')}:{String(timeLeft % 60).padStart(2, '0')}
            </div>
          )}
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
                  <img
                    src={currentItem.signedUrl}
                    alt={t('vote.photo_n', { n: currentPos + 1 })}
                    className="w-full object-contain"
                    style={{ maxHeight: '60vh', backgroundColor: '#000' }}
                  />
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

            {/* Participant management during live contest */}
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
    </PageLayout>
  );
}
