import type { Photo, Vote, PhotoScore } from './types.js';

/**
 * Compute per-photo average scores for a given round.
 * A contestant's own votes on their own photos are silently ignored
 * (they should never reach here, but we guard anyway).
 */
export function scorePhotos(photos: Photo[], votes: Vote[]): PhotoScore[] {
  const photoMap = new Map<string, Photo>(photos.map((p) => [p.id, p]));

  // Group valid votes by photo
  const grouped = new Map<string, number[]>();
  for (const vote of votes) {
    const photo = photoMap.get(vote.photoId);
    if (!photo) continue;
    if (photo.contestantId === vote.voterId) continue; // owner cannot vote for own photo
    if (vote.score < 1 || vote.score > 10) continue;  // invalid score guard

    const existing = grouped.get(vote.photoId) ?? [];
    existing.push(vote.score);
    grouped.set(vote.photoId, existing);
  }

  return photos.map((photo) => {
    const scores = grouped.get(photo.id) ?? [];
    const average =
      scores.length === 0
        ? 0
        : scores.reduce((a, b) => a + b, 0) / scores.length;

    return {
      photoId: photo.id,
      contestantId: photo.contestantId,
      average,
      voteCount: scores.length,
    };
  });
}
