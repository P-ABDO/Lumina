import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { planRounds } from '../planRounds.js';

describe('planRounds', () => {
  // Table from the spec (section 5.6)
  const table: Array<[number, number]> = [
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 2],
    [6, 3],
    [8, 3],
    [9, 3],
    [16, 4],
  ];

  it.each(table)('planRounds(%i) → %i rounds', (n, expectedRounds) => {
    expect(planRounds(n)).toHaveLength(expectedRounds);
  });

  it('always ends with the Final (2 contestants)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 100 }), (n) => {
        const rounds = planRounds(n);
        const final = rounds[rounds.length - 1]!;
        expect(final.contestantCount).toBe(2);
        expect(final.qualifiersOut).toBe(1);
      })
    );
  });

  it('contestant count strictly decreases each round', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 100 }), (n) => {
        const rounds = planRounds(n);
        for (let i = 1; i < rounds.length; i++) {
          expect(rounds[i]!.contestantCount).toBeLessThan(rounds[i - 1]!.contestantCount);
        }
      })
    );
  });

  it('qualifiersOut of round N equals contestantCount of round N+1', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 100 }), (n) => {
        const rounds = planRounds(n);
        for (let i = 0; i < rounds.length - 1; i++) {
          expect(rounds[i]!.qualifiersOut).toBe(rounds[i + 1]!.contestantCount);
        }
      })
    );
  });

  it('throws for n < 2', () => {
    expect(() => planRounds(1)).toThrow();
    expect(() => planRounds(0)).toThrow();
  });
});
