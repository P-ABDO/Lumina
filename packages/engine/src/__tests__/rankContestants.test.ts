import { describe, it, expect } from 'vitest';
import { rankContestants } from '../rankContestants.js';
import type { PhotoScore } from '../types.js';

describe('rankContestants', () => {
  it('ranks by round average descending', () => {
    const scores: PhotoScore[] = [
      { photoId: 'p1', contestantId: 'c1', average: 7.5, voteCount: 4 },
      { photoId: 'p2', contestantId: 'c2', average: 8.0, voteCount: 4 },
      { photoId: 'p3', contestantId: 'c3', average: 6.0, voteCount: 4 },
    ];
    const result = rankContestants(scores, 2);
    expect(result[0]!.contestantId).toBe('c2');
    expect(result[1]!.contestantId).toBe('c1');
    expect(result[2]!.contestantId).toBe('c3');
  });

  it('marks correct qualifiers', () => {
    const scores: PhotoScore[] = [
      { photoId: 'p1', contestantId: 'c1', average: 9, voteCount: 3 },
      { photoId: 'p2', contestantId: 'c2', average: 7, voteCount: 3 },
      { photoId: 'p3', contestantId: 'c3', average: 5, voteCount: 3 },
    ];
    const result = rankContestants(scores, 2);
    expect(result.find((r) => r.contestantId === 'c1')!.qualifies).toBe(true);
    expect(result.find((r) => r.contestantId === 'c2')!.qualifies).toBe(true);
    expect(result.find((r) => r.contestantId === 'c3')!.qualifies).toBe(false);
  });

  it('all tied at boundary → all qualify', () => {
    const scores: PhotoScore[] = [
      { photoId: 'p1', contestantId: 'c1', average: 8, voteCount: 3 },
      { photoId: 'p2', contestantId: 'c2', average: 8, voteCount: 3 },
      { photoId: 'p3', contestantId: 'c3', average: 8, voteCount: 3 },
    ];
    const result = rankContestants(scores, 2);
    expect(result.every((r) => r.qualifies)).toBe(true);
  });
});
