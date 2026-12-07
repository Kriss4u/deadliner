/** Product rules in one place, so they are easy to find and tune. */
export const RULES = {
  // Accounts and security
  sessionDays: 30,
  mfaSessionMinutes: 10,
  maxMfaAttempts: 5,
  emailTokenHours: 24,
  maxSignupsPerIpPerDay: 3,
  recoveryCodeCount: 10,

  // Goals
  minDeadlineMinutes: 60,
  maxDeadlineDays: 365,
  /** The author can delete a goal shortly after creating it (typos), not later to dodge a failure. */
  deleteWindowMinutes: 60,

  // Voting
  votingDays: 7,
  extensionDays: 3,
  minVotes: 3,
  /** Share of "done" votes needed for a goal to count as done. */
  doneThreshold: 0.6,

  // Who may vote
  voterMinGithubAgeDays: 90,
  voterMinAccountAgeDays: 7,
  voterMinSubmittedGoals: 1,

  // Reputation
  reputation: {
    done: 100,
    /** Extra points per full week the goal ran, up to the cap. */
    donePerWeekBonus: 10,
    doneBonusCap: 50,
    failed: -50,
    unverified: 50,
    voteAgreed: 5,
  },
} as const;
