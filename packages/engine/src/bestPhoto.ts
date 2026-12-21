import type { PhotoScore } from './types.js';

export type BestPhotoEntry = PhotoScore & { globalRank: number };

/**
 * Determine the best photos across all rounds.
 * Each photo's score is the average of all votes it received across any round
 * it appeared in (passed as a flat list of PhotoScore from all rounds).
 *
 * Returns the top `take` photos sorted by average descending.
 */
export function bestPhotos(allRoundScores: PhotoScore[], take = 3): BestPhotoEntry[] {
  // Aggregate by photoId across rounds
  const agg = new Map<string, { contestantId: string; totalScore: number; voteCount: number }>();
  for (const ps of allRoundScores) {
    const existing = agg.get(ps.photoId);
    if (existing) {
      existing.totalScore += ps.average * ps.voteCount;
      existing.voteCount += ps.voteCount;
    } else {
      agg.set(ps.photoId, {
        contestantId: ps.contestantId,
        totalScore: ps.average * ps.voteCount,
        voteCount: ps.voteCount,
      });
    }
  }

  const photos: PhotoScore[] = Array.from(agg.entries()).map(([photoId, data]) => ({
    photoId,
    contestantId: data.contestantId,
    average: data.voteCount === 0 ? 0 : data.totalScore / data.voteCount,
    voteCount: data.voteCount,
  }));

  photos.sort((a, b) => b.average - a.average);

  return photos.slice(0, take).map((p, i) => ({ ...p, globalRank: i + 1 }));
}
