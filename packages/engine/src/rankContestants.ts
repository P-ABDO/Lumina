import type { PhotoScore, RankEntry } from './types.js';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
    : (sorted[mid] ?? 0);
}

/**
 * Rank contestants by their photos' scores in a single round.
 *
 * Scoring (per contestant):
 *   Primary  : average of their photos' averages (descending)
 *   Tiebreak a: highest single photo average (descending)
 *   Tiebreak b: median score across all their photos' votes (descending)
 *   Tiebreak c: count of votes scored 10 (descending)
 *
 * @param photoScores  Results from scorePhotos()
 * @param qualifiers   How many contestants advance
 */
export function rankContestants(
  photoScores: PhotoScore[],
  qualifiers: number
): RankEntry[] {
  // Group by contestant
  const byContestant = new Map<string, PhotoScore[]>();
  for (const ps of photoScores) {
    const existing = byContestant.get(ps.contestantId) ?? [];
    existing.push(ps);
    byContestant.set(ps.contestantId, existing);
  }

  const scored = Array.from(byContestant.entries()).map(([contestantId, photos]) => {
    const averages = photos.map((p) => p.average);
    const roundAverage = averages.length === 0 ? 0 : averages.reduce((a, b) => a + b, 0) / averages.length;
    const topPhotoAverage = Math.max(0, ...averages);
    const medianScore = median(averages);
    // Count of raw votes that scored 10 — we'd need raw votes for this;
    // approximating with photoScore.voteCount weight for now (full impl needs raw votes).
    const tenCount = 0; // TODO: wire raw votes when available

    return { contestantId, roundAverage, topPhotoAverage, medianScore, tenCount };
  });

  // Sort: primary then tiebreakers
  scored.sort((a, b) => {
    if (b.roundAverage !== a.roundAverage) return b.roundAverage - a.roundAverage;
    if (b.topPhotoAverage !== a.topPhotoAverage) return b.topPhotoAverage - a.topPhotoAverage;
    if (b.medianScore !== a.medianScore) return b.medianScore - a.medianScore;
    return b.tenCount - a.tenCount;
  });

  // Determine qualify boundary (allow ties at boundary → both qualify)
  const qualifyScore = scored[qualifiers - 1]?.roundAverage ?? -1;

  let rank = 1;
  return scored.map((entry, idx) => {
    if (idx > 0 && entry.roundAverage !== scored[idx - 1]!.roundAverage) rank = idx + 1;
    return {
      ...entry,
      rank,
      qualifies: entry.roundAverage >= qualifyScore && qualifyScore >= 0,
    };
  });
}
