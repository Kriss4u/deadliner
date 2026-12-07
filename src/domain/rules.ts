/** Product rules in one place, so they are easy to find and tune. */
export const RULES = {
  sessionDays: 30,
  mfaSessionMinutes: 10,
  maxMfaAttempts: 5,
  emailTokenHours: 24,
  maxSignupsPerIpPerDay: 3,
  recoveryCodeCount: 10,
} as const;
