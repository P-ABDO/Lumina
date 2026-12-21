import { describe, it, expect } from 'vitest';
import { scorePhotos } from '../scorePhotos.js';
import type { Photo, Vote } from '../types.js';

describe('scorePhotos', () => {
  const photos: Photo[] = [
    { id: 'p1', contestantId: 'c1' },
    { id: 'p2', contestantId: 'c2' },
  ];

  it('computes correct averages', () => {
    const votes: Vote[] = [
      { photoId: 'p1', voterId: 'c2', score: 8 },
      { photoId: 'p1', voterId: 'c3', score: 6 },
      { photoId: 'p2', voterId: 'c1', score: 9 },
    ];
    const result = scorePhotos(photos, votes);
    const p1 = result.find((r) => r.photoId === 'p1')!;
    const p2 = result.find((r) => r.photoId === 'p2')!;
    expect(p1.average).toBe(7);
    expect(p2.average).toBe(9);
  });

  it('NEVER counts an owner vote for their own photo', () => {
    const votes: Vote[] = [
      { photoId: 'p1', voterId: 'c1', score: 10 }, // owner — must be ignored
      { photoId: 'p1', voterId: 'c2', score: 6 },
    ];
    const result = scorePhotos(photos, votes);
    const p1 = result.find((r) => r.photoId === 'p1')!;
    expect(p1.average).toBe(6);
    expect(p1.voteCount).toBe(1);
  });

  it('returns average 0 and voteCount 0 when no valid votes', () => {
    const result = scorePhotos(photos, []);
    result.forEach((ps) => {
      expect(ps.average).toBe(0);
      expect(ps.voteCount).toBe(0);
    });
  });
});
