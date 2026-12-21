import type { RoundPlan } from './types.js';

/**
 * Generate the round plan for a contest with `n` contestants.
 *
 * Rule: each round keeps ⌊count / 2⌋ qualifiers (min 2),
 * stopping when exactly 2 remain (the Final).
 *
 * Returns rounds in order: earliest first, Final last.
 */
export function planRounds(n: number): RoundPlan[] {
  if (!Number.isInteger(n) || n < 2) {
    throw new RangeError(`planRounds: need at least 2 contestants, got ${n}`);
  }

  const rounds: RoundPlan[] = [];
  let current = n;
  let roundNumber = 1;

  while (current > 2) {
    const qualifiers = Math.max(2, Math.floor(current / 2));
    rounds.push({ roundNumber, contestantCount: current, qualifiersOut: qualifiers });
    current = qualifiers;
    roundNumber++;
  }

  // Final
  rounds.push({ roundNumber, contestantCount: 2, qualifiersOut: 1 });

  return rounds;
}
