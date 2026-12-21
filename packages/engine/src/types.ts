// ─── Core domain types ───────────────────────────────────────────────────────

export type RoundPlan = {
  roundNumber: number;
  contestantCount: number;
  qualifiersOut: number; // how many advance to the next round
};

export type Photo = {
  id: string;
  contestantId: string;
};

export type Vote = {
  photoId: string;
  voterId: string;
  score: number; // integer 1–10
};

export type PhotoScore = {
  photoId: string;
  contestantId: string;
  average: number;
  voteCount: number;
};

export type ContestantScore = {
  contestantId: string;
  roundAverage: number;
  topPhotoAverage: number; // tiebreaker (a): highest single photo score
  medianScore: number;     // tiebreaker (b)
  tenCount: number;        // tiebreaker (c): number of 10 votes received
};

export type RankEntry = ContestantScore & {
  rank: number;
  qualifies: boolean;
};
