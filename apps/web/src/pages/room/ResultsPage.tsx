import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase';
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
};

type MemberProfile = { display_name: string };

type Member = {
  user_id: string;
  role: string;
  out_round: number | null;
  profiles: MemberProfile | null;
};

type Round = {
  id: string;
  number: number;
  contestants_in: number;
  qualifiers_out: number;
  finished_at: string | null;
};

type RoundResult = {
  round_id: string;
  contestant_id: string;
  rank: number;
  round_average: number;
  qualifies: boolean;
};

type Photo = {
  id: string;
  storage_path: string;
  avg?: number | undefined;
  vote_count?: number | undefined;
  owner_id?: string | undefined;
  owner_name?: string | undefined;
  signedUrl?: string | undefined;
};

/* ── Helpers ─────────────────────────────────────────────────── */
async function signPhotos(photos: Photo[]): Promise<Photo[]> {
  const paths = photos.map(p => p.storage_path).filter(Boolean);
  if (paths.length === 0) return photos;
  const { data } = await supabase.storage.from('photos').createSignedUrls(paths, 3600);
  const urlMap = new Map<string, string>();
  (data ?? []).forEach(e => { if (e.signedUrl && e.path != null) urlMap.set(e.path, e.signedUrl); });
  return photos.map(p => {
    const signed = urlMap.get(p.storage_path);
    return signed != null ? { ...p, signedUrl: signed } : { ...p };
  });
}

function medal(rank: number) {
  return `#${rank}`;
}

/* ── Component ───────────────────────────────────────────────── */
export default function ResultsPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [roundResults, setRoundResults] = useState<RoundResult[]>([]);
  const [topPhotos, setTopPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [memberError, setMemberError] = useState('');

  const fetchData = useCallback(async () => {
    if (!id || !user) return;

    const { data: roomData } = await supabase.from('rooms').select('*').eq('id', id).single();
    if (!roomData) { navigate('/rooms'); return; }
    setRoom(roomData as Room);

    // Members
    const { data: membersData } = await supabase
      .from('room_members')
      .select('user_id, role, out_round, profiles(display_name)')
      .eq('room_id', id)
      .eq('status', 'joined');
    const fetchedMembers = (membersData ?? []) as unknown as Member[];
    if (!fetchedMembers.some((m) => m.user_id === user.id)) {
      navigate('/rooms', { replace: true });
      return;
    }
    setMembers(fetchedMembers);

    // Rounds
    const { data: roundsData } = await supabase
      .from('rounds')
      .select('id, number, contestants_in, qualifiers_out, finished_at')
      .eq('room_id', id)
      .order('number', { ascending: true });
    const fetchedRounds = (roundsData ?? []) as Round[];
    setRounds(fetchedRounds);

    if (fetchedRounds.length === 0) {
      setRoundResults([]);
      setTopPhotos([]);
      setLoading(false);
      return;
    }

    const roundIds = fetchedRounds.map(r => r.id);

    // Authoritative round_results first; fall back to computing from ALL votes
    const { data: resultsData } = await supabase
      .from('round_results')
      .select('round_id, contestant_id, rank, round_average, qualifies')
      .in('round_id', roundIds);

    let resolvedResults = (resultsData ?? []) as RoundResult[];

    // Filter out any non-contestants (e.g., demoted to audience or removed)
    const activeContestantIds = new Set(
      fetchedMembers.filter((m) => m.role !== 'audience').map((m) => m.user_id),
    );
    resolvedResults = resolvedResults.filter((r) => activeContestantIds.has(r.contestant_id));

    if (resolvedResults.length === 0) {
      const { data: votesRaw } = await supabase
        .from('votes')
        .select('round_id, photo_id, score')
        .in('round_id', roundIds);

      const { data: ownersRaw } = await supabase
        .from('photo_owners')
        .select('photo_id, owner_id')
        .in('photo_id', (votesRaw ?? []).map((v: { photo_id: string }) => v.photo_id));

      const photoToOwner = new Map<string, string>();
      (ownersRaw ?? []).forEach((o: { photo_id: string; owner_id: string }) =>
        photoToOwner.set(o.photo_id, o.owner_id),
      );

      // Per round → per contestant → accumulate scores
      const roundContestantScores = new Map<string, Map<string, { total: number; count: number }>>();
      (votesRaw ?? []).forEach((v: { round_id: string; photo_id: string; score: number }) => {
        const owner = photoToOwner.get(v.photo_id);
        if (!owner || !activeContestantIds.has(owner)) return;
        if (!roundContestantScores.has(v.round_id))
          roundContestantScores.set(v.round_id, new Map());
        const cmap = roundContestantScores.get(v.round_id)!;
        const cur = cmap.get(owner) ?? { total: 0, count: 0 };
        cmap.set(owner, { total: cur.total + v.score, count: cur.count + 1 });
      });

      resolvedResults = [];
      roundContestantScores.forEach((cmap, roundId) => {
        const sorted = [...cmap.entries()]
          .map(([cid, s]) => ({
            cid,
            avg: s.total / Math.max(1, s.count),
            count: s.count,
          }))
          .sort((a, b) => b.avg - a.avg || b.count - a.count || a.cid.localeCompare(b.cid));
        const qualifyCount = Math.max(1, Math.ceil(sorted.length / 2));
        sorted.forEach((entry, i) => {
          resolvedResults.push({
            round_id: roundId,
            contestant_id: entry.cid,
            rank: i + 1,
            round_average: entry.avg,
            qualifies: i < qualifyCount,
          });
        });
      });
    }

    setRoundResults(resolvedResults);

    // Top photos across ALL rounds of the contest (aggregate average, no rater identities)
    const { data: photoRes } = await supabase
      .from('photo_results')
      .select('photo_id, average, vote_count')
      .in('round_id', roundIds);

    const scoreAgg = new Map<string, { avg: number; count: number }>();
    if (photoRes && photoRes.length > 0) {
      const weightedAgg = new Map<string, { weightedSum: number; count: number }>();
      (photoRes as { photo_id: string; average: number | string; vote_count: number }[]).forEach((pr) => {
        const avgNum = Number(pr.average);
        const cur = weightedAgg.get(pr.photo_id) ?? { weightedSum: 0, count: 0 };
        weightedAgg.set(pr.photo_id, {
          weightedSum: cur.weightedSum + avgNum * pr.vote_count,
          count: cur.count + pr.vote_count,
        });
      });
      weightedAgg.forEach((v, pid) => {
        if (v.count > 0) {
          scoreAgg.set(pid, { avg: v.weightedSum / v.count, count: v.count });
        }
      });
    } else {
      const { data: allVotes } = await supabase
        .from('votes')
        .select('photo_id, score')
        .in('round_id', roundIds);

      const rawAgg = new Map<string, { total: number; count: number }>();
      ((allVotes ?? []) as { photo_id: string; score: number }[]).forEach(v => {
        const cur = rawAgg.get(v.photo_id) ?? { total: 0, count: 0 };
        rawAgg.set(v.photo_id, { total: cur.total + v.score, count: cur.count + 1 });
      });
      rawAgg.forEach((v, pid) => {
        scoreAgg.set(pid, { avg: v.total / Math.max(1, v.count), count: v.count });
      });
    }

    if (scoreAgg.size > 0) {
      const photoIds = Array.from(scoreAgg.keys());
      const [{ data: photosData }, { data: ownersData }] = await Promise.all([
        supabase.from('photos').select('id, storage_path').in('id', photoIds),
        supabase.from('photo_owners').select('photo_id, owner_id, profiles(display_name)').in('photo_id', photoIds),
      ]);

      const ownerMap = new Map<string, { owner_id: string; owner_name: string }>();
      (ownersData ?? []).forEach((o: { photo_id: string; owner_id: string; profiles: { display_name: string } | { display_name: string }[] | null }) => {
        const displayName = Array.isArray(o.profiles)
          ? (o.profiles[0]?.display_name ?? '?')
          : (o.profiles?.display_name ?? '?');
        ownerMap.set(o.photo_id, { owner_id: o.owner_id, owner_name: displayName });
      });

      const photos: Photo[] = (photosData ?? []).map((p: { id: string; storage_path: string }) => ({
        id: p.id,
        storage_path: p.storage_path,
        avg: scoreAgg.get(p.id)?.avg ?? undefined,
        vote_count: scoreAgg.get(p.id)?.count ?? undefined,
        owner_id: ownerMap.get(p.id)?.owner_id ?? undefined,
        owner_name: ownerMap.get(p.id)?.owner_name ?? undefined,
      }));

      photos.sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0) || (b.vote_count ?? 0) - (a.vote_count ?? 0) || a.id.localeCompare(b.id));
      const top = photos.slice(0, 3);
      const signed = await signPhotos(top);
      setTopPhotos(signed);
    } else {
      setTopPhotos([]);
    }

    setLoading(false);
  }, [id, user, navigate]);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Keep results synced if host removes/demotes a contestant
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`results-sync-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${id}` }, () => {
        void fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_state', filter: `room_id=eq.${id}` }, () => {
        void fetchData();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [id, fetchData]);

  /* ── Build deterministic leaderboard & single authoritative winner ── */
  const roundNumberById = new Map(rounds.map((r) => [r.id, r.number]));

  const leaderboard = members
    .filter(m => m.role !== 'audience')
    .map(m => {
      const userResults = roundResults.filter(r => r.contestant_id === m.user_id);
      const lastResult = [...userResults].sort((a, b) => {
        const ra = roundNumberById.get(a.round_id) ?? 0;
        const rb = roundNumberById.get(b.round_id) ?? 0;
        return rb - ra;
      })[0];

      return {
        user_id: m.user_id,
        name: m.profiles?.display_name ?? t('room.unknown'),
        out_round: m.out_round,
        last_round_num: lastResult ? (roundNumberById.get(lastResult.round_id) ?? 0) : 0,
        last_avg: lastResult ? Number(lastResult.round_average) : 0,
        last_rank: lastResult?.rank ?? 999,
      };
    })
    .sort((a, b) =>
      b.last_round_num - a.last_round_num ||
      a.last_rank - b.last_rank ||
      b.last_avg - a.last_avg ||
      a.user_id.localeCompare(b.user_id),
    );

  // Winner is ALWAYS leaderboard[0] across every screen (identical deterministic sort)
  const winnerEntry = leaderboard[0] ?? null;
  const winnerName = winnerEntry?.name ?? t('results.unknown_winner');
  const winnerAvg = winnerEntry && winnerEntry.last_avg > 0 ? winnerEntry.last_avg : null;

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

  if (!room) {
    return (
      <PageLayout>
        <div className="py-20 text-center" style={{ color: 'var(--color-muted)' }}>
          {t('room.not_found')}
        </div>
      </PageLayout>
    );
  }

  const isFinished = room.status === 'finished';

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl">
        {/* Hero */}
        <div className="mb-8 text-center">
          <div className="mb-3 flex justify-center">
            {isFinished ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-12 w-12" style={{ color: 'var(--color-accent)' }}>
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                <path d="M4 22h16" />
                <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-12 w-12" style={{ color: 'var(--color-accent)' }}>
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </svg>
            )}
          </div>
          <h1 className="text-3xl font-bold" style={{ color: 'var(--color-ink)' }}>
            {room.title}
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-muted)' }}>
            {isFinished ? t('results.contest_complete') : t('results.round_summary')}
          </p>
        </div>

        {/* Winner reveal (only if finished) */}
        {isFinished && (
          <Card className="mb-8 text-center">
            {!revealed ? (
              <div>
                <p className="mb-4 text-lg font-medium" style={{ color: 'var(--color-muted)' }}>
                  {t('results.winner_reveal_prompt')}
                </p>
                <Button size="lg" className="w-full" onClick={() => setRevealed(true)}>
                  {t('results.reveal_winner')}
                </Button>
              </div>
            ) : (
              <div className="animate-reveal">
                <div className="mb-3 flex justify-center">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-10 w-10" style={{ color: 'var(--color-accent)' }}>
                    <circle cx="12" cy="8" r="6" />
                    <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                  </svg>
                </div>
                <h2 className="mb-1 text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
                  {winnerName}
                </h2>
                <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
                  {t('results.winner_label')}
                </p>
                {winnerAvg !== null && winnerAvg > 0 && (
                  <div className="mt-3 inline-block rounded-btn px-4 py-1" style={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-accent)' }}>
                    ★ {Number(winnerAvg).toFixed(2)} / 10
                  </div>
                )}
              </div>
            )}
          </Card>
        )}

        {/* Leaderboard */}
        <Card className="mb-6">
          <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
            {t('results.leaderboard')}
          </h2>
          <div className="flex flex-col gap-2">
            {leaderboard.map((entry, i) => (
              <div
                key={entry.user_id}
                className="flex items-center justify-between rounded-btn px-4 py-3"
                style={{
                  backgroundColor: i === 0 && isFinished ? 'rgba(var(--color-accent-rgb, 99 102 241) / 0.1)' : 'var(--color-surface)',
                  borderLeft: i === 0 && isFinished ? '3px solid var(--color-accent)' : '3px solid transparent',
                }}
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 text-center text-lg font-bold">
                    {revealed || !isFinished ? medal(i + 1) : '?'}
                  </span>
                  <div>
                    <span className="font-medium" style={{ color: 'var(--color-ink)' }}>
                      {entry.name}
                      {entry.user_id === user?.id && (
                        <span className="ms-2 text-xs" style={{ color: 'var(--color-muted)' }}>(you)</span>
                      )}
                    </span>
                    {entry.out_round !== null && (
                      <div className="text-xs" style={{ color: 'var(--color-muted)' }}>
                        {t('results.eliminated_round', { n: entry.out_round })}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  {entry.last_avg > 0 && (
                    <span className="text-sm font-bold" style={{ color: 'var(--color-accent)' }}>
                      {Number(entry.last_avg).toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Round-by-round breakdown */}
        {rounds.length > 0 && (
          <Card className="mb-6">
            <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('results.round_breakdown')}
            </h2>
            <div className="flex flex-col gap-4">
              {rounds.map(round => {
                const rResults = roundResults
                  .filter(r => r.round_id === round.id)
                  .sort((a, b) => a.rank - b.rank);
                return (
                  <div key={round.id}>
                    <div className="mb-2 flex items-center gap-2">
                      <Badge variant="accent">{t('results.round_n', { n: round.number })}</Badge>
                      <span className="text-xs" style={{ color: 'var(--color-muted)' }}>
                        {round.contestants_in} {t('results.in')} → {round.qualifiers_out} {t('results.advance')}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      {rResults.map(rr => {
                        const member = members.find(m => m.user_id === rr.contestant_id);
                        return (
                          <div
                            key={rr.contestant_id}
                            className="flex items-center justify-between rounded px-3 py-1.5 text-sm"
                            style={{ backgroundColor: 'var(--color-canvas)' }}
                          >
                            <span style={{ color: 'var(--color-ink)' }}>
                              {medal(rr.rank)} {member?.profiles?.display_name ?? '?'}
                            </span>
                            <div className="flex items-center gap-2">
                              <span style={{ color: 'var(--color-muted)' }}>
                                ★ {Number(rr.round_average).toFixed(2)}
                              </span>
                              {rr.qualifies ? (
                                <Badge variant="success">✓</Badge>
                              ) : (
                                <Badge variant="danger">✗</Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* Hall of Fame — top 3 photos across the contest */}
        {topPhotos.length > 0 && (revealed || !isFinished) && (
          <Card className="mb-6">
            <h2 className="mb-4 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('results.hall_of_fame')}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {topPhotos.slice(0, 3).map((photo, i) => (
                <div
                  key={photo.id}
                  className="overflow-hidden rounded-btn"
                  style={{ backgroundColor: 'var(--color-surface)' }}
                >
                  <div className="relative">
                    <img
                      src={photo.signedUrl ?? ''}
                      alt={t('vote.photo_n', { n: i + 1 })}
                      className="h-48 w-full object-cover"
                    />
                    <div className="absolute left-2 top-2 rounded-btn px-2 py-0.5 text-sm font-bold" style={{ backgroundColor: 'rgba(0,0,0,0.6)', color: 'white' }}>
                      #{i + 1}
                    </div>
                    {photo.avg !== undefined && (
                      <div className="absolute right-2 top-2 rounded-btn px-2 py-0.5 text-sm font-bold" style={{ backgroundColor: 'rgba(0,0,0,0.6)', color: 'white' }}>
                        ★ {Number(photo.avg).toFixed(2)}
                      </div>
                    )}
                  </div>
                  {photo.owner_name && (
                    <div className="px-3 py-2 text-xs" style={{ color: 'var(--color-muted)' }}>
                      {photo.owner_name} · {photo.vote_count} {t('results.votes')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Host participant management (available at any stage) */}
        {room.host_id === user?.id && members.some((m) => m.user_id !== room.host_id) && (
          <Card className="mb-6">
            <h2 className="mb-3 font-semibold" style={{ color: 'var(--color-ink)' }}>
              {t('room.manage_members')}
            </h2>
            <HostParticipantsSection
              roomId={room.id}
              hostId={room.host_id}
              members={members}
              error={memberError}
              onError={setMemberError}
              onDone={fetchData}
            />
          </Card>
        )}

        {/* Actions */}
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => navigate(`/room/${id}`)}>
            ← {t('results.back_to_room')}
          </Button>
          <Button variant="ghost" onClick={() => navigate('/rooms')}>
            {t('results.my_rooms')}
          </Button>
        </div>
      </div>
    </PageLayout>
  );
}
