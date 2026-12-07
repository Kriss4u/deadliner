import { RULES } from './rules.js';

export type GoalStatus = 'active' | 'voting' | 'done' | 'failed' | 'unverified';

const DAY = 86_400_000;

/** Final result of a vote, or 'extend' when there were too few votes the first time. */
export type VoteOutcome = 'done' | 'failed' | 'unverified' | 'extend';

export function voteOutcome(votesDone: number, votesNotDone: number, alreadyExtended: boolean): VoteOutcome {
  const total = votesDone + votesNotDone;
  if (total < RULES.minVotes) return alreadyExtended ? 'unverified' : 'extend';
  return votesDone / total >= RULES.doneThreshold ? 'done' : 'failed';
}

/** Reputation change for the author when a goal is resolved. */
export function authorReputationDelta(
  outcome: Exclude<VoteOutcome, 'extend'>,
  createdAt: Date,
  deadlineAt: Date,
): number {
  const r = RULES.reputation;
  if (outcome === 'failed') return r.failed;
  if (outcome === 'unverified') return r.unverified;
  const weeks = Math.floor((deadlineAt.getTime() - createdAt.getTime()) / (7 * DAY));
  return r.done + Math.min(r.doneBonusCap, Math.max(0, weeks) * r.donePerWeekBonus);
}

export interface VoterFacts {
  userId: string;
  githubCreatedAt: Date;
  accountCreatedAt: Date;
  submittedGoals: number;
}

export interface GoalFacts {
  authorId: string;
  status: GoalStatus;
  votingEndsAt: Date | null;
}

export type Eligibility = { ok: true } | { ok: false; reason: string };

/** Who may vote on a goal. Each failed rule comes with a message for the user. */
export function canVote(voter: VoterFacts, goal: GoalFacts, now: Date = new Date()): Eligibility {
  if (goal.status !== 'voting' || !goal.votingEndsAt || goal.votingEndsAt <= now) {
    return { ok: false, reason: 'Voting is not open for this goal.' };
  }
  if (voter.userId === goal.authorId) return { ok: false, reason: 'You cannot vote on your own goal.' };
  const githubDays = (now.getTime() - voter.githubCreatedAt.getTime()) / DAY;
  if (githubDays < RULES.voterMinGithubAgeDays) {
    return { ok: false, reason: `Your GitHub account must be at least ${RULES.voterMinGithubAgeDays} days old to vote.` };
  }
  const accountDays = (now.getTime() - voter.accountCreatedAt.getTime()) / DAY;
  if (accountDays < RULES.voterMinAccountAgeDays) {
    const left = Math.ceil(RULES.voterMinAccountAgeDays - accountDays);
    return { ok: false, reason: `New accounts can vote after ${RULES.voterMinAccountAgeDays} days (${left} to go).` };
  }
  if (voter.submittedGoals < RULES.voterMinSubmittedGoals) {
    return { ok: false, reason: 'Submit one goal of your own before reviewing others.' };
  }
  return { ok: true };
}

/** Validates a deadline chosen in the form. Returns an error message or null. */
export function deadlineError(deadline: Date, now: Date = new Date()): string | null {
  if (Number.isNaN(deadline.getTime())) return 'Pick a valid date and time.';
  if (deadline.getTime() < now.getTime() + RULES.minDeadlineMinutes * 60_000) {
    return `The deadline must be at least ${RULES.minDeadlineMinutes} minutes from now.`;
  }
  if (deadline.getTime() > now.getTime() + RULES.maxDeadlineDays * DAY) {
    return `The deadline can be at most ${RULES.maxDeadlineDays} days away.`;
  }
  return null;
}

/** Accepts `owner/name` or a GitHub URL. */
export function parseRepo(input: string): { owner: string; name: string } | null {
  const trimmed = input.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  const m =
    trimmed.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)$/i) ??
    trimmed.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) return null;
  const [, owner, name] = m;
  if (!owner || !name || owner.length > 39 || name.length > 100) return null;
  return { owner, name };
}
