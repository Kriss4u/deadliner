import type { PoolClient } from 'pg';
import { transaction, type Db } from '../db/pool.js';
import { authorReputationDelta, voteOutcome } from '../domain/goals.js';
import { RULES } from '../domain/rules.js';

type FinalOutcome = 'done' | 'failed' | 'unverified';

/**
 * Moves goals through their lifecycle when deadlines and voting periods pass.
 *
 * Free hosting puts the app to sleep, so there is no reliable timer. Instead
 * this runs on page views (throttled) and every few minutes while awake.
 * It is safe to run concurrently: each goal is locked while it is processed.
 */
export class GoalLifecycle {
  private lastRun = 0;
  private running: Promise<unknown> | null = null;

  constructor(private readonly db: Db) {}

  /** Runs `advance` at most once per `minIntervalMs`. */
  async maybeAdvance(minIntervalMs = 30_000): Promise<void> {
    if (this.running) {
      await this.running;
      return;
    }
    if (Date.now() - this.lastRun < minIntervalMs) return;
    this.lastRun = Date.now();
    this.running = this.advance().finally(() => {
      this.running = null;
    });
    await this.running;
  }

  async advance(now: Date = new Date()): Promise<{ opened: number; resolved: number }> {
    // Submitted goals whose deadline passed: open voting.
    const opened = await this.db.query(
      `UPDATE goals
          SET status = 'voting',
              voting_ends_at = deadline_at + make_interval(days => $2),
              updated_at = now()
        WHERE status = 'active' AND deadline_at <= $1 AND submitted_at IS NOT NULL`,
      [now, RULES.votingDays],
    );

    // Goals to resolve: not submitted in time, or voting finished.
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM goals
        WHERE (status = 'active' AND deadline_at <= $1 AND submitted_at IS NULL)
           OR (status = 'voting' AND voting_ends_at <= $1)
        ORDER BY id`,
      [now],
    );
    let resolved = 0;
    for (const { id } of rows) {
      if (await transaction(this.db, (client) => this.resolveOne(client, String(id), now))) resolved++;
    }
    return { opened: opened.rowCount ?? 0, resolved };
  }

  private async resolveOne(client: PoolClient, goalId: string, now: Date): Promise<boolean> {
    // SKIP LOCKED: if another request is already resolving this goal, leave it to them.
    const { rows } = await client.query(
      `SELECT id, user_id, status, deadline_at, voting_ends_at, voting_extended, submitted_at, created_at
         FROM goals WHERE id = $1 FOR UPDATE SKIP LOCKED`,
      [goalId],
    );
    const goal = rows[0];
    if (!goal) return false;

    let outcome: FinalOutcome;
    let tally = { done: null as number | null, notDone: null as number | null };

    if (goal.status === 'active' && goal.deadline_at <= now && !goal.submitted_at) {
      outcome = 'failed';
    } else if (goal.status === 'voting' && goal.voting_ends_at <= now) {
      const t = await client.query<{ done: string; not_done: string }>(
        `SELECT count(*) FILTER (WHERE done) AS done, count(*) FILTER (WHERE NOT done) AS not_done
           FROM votes WHERE goal_id = $1`,
        [goalId],
      );
      const done = Number(t.rows[0]?.done ?? 0);
      const notDone = Number(t.rows[0]?.not_done ?? 0);
      const result = voteOutcome(done, notDone, goal.voting_extended);
      if (result === 'extend') {
        await client.query(
          `UPDATE goals SET voting_ends_at = voting_ends_at + make_interval(days => $2),
                  voting_extended = true, updated_at = now()
            WHERE id = $1`,
          [goalId, RULES.extensionDays],
        );
        return false;
      }
      outcome = result;
      tally = { done, notDone };
    } else {
      return false; // state changed in the meantime
    }

    await client.query(
      `UPDATE goals SET status = $2, votes_done = $3, votes_not_done = $4, resolved_at = $5, updated_at = now()
        WHERE id = $1`,
      [goalId, outcome, tally.done, tally.notDone, now],
    );

    // Author: reputation and streak.
    const delta = authorReputationDelta(outcome, goal.created_at, goal.deadline_at);
    await client.query(
      `INSERT INTO reputation_events (user_id, goal_id, delta, reason) VALUES ($1, $2, $3, $4)`,
      [goal.user_id, goalId, delta, `goal_${outcome}`],
    );
    await client.query(
      `UPDATE users
          SET reputation = GREATEST(0, reputation + $2),
              current_streak = CASE $3::text WHEN 'done' THEN current_streak + 1
                                             WHEN 'failed' THEN 0
                                             ELSE current_streak END,
              best_streak = GREATEST(best_streak,
                              CASE $3::text WHEN 'done' THEN current_streak + 1 ELSE 0 END),
              updated_at = now()
        WHERE id = $1`,
      [goal.user_id, delta, outcome],
    );

    // Reviewers who agreed with the final verdict.
    if (outcome === 'done' || outcome === 'failed') {
      const agreed = outcome === 'done';
      await client.query(
        `INSERT INTO reputation_events (user_id, goal_id, delta, reason)
         SELECT user_id, goal_id, $3, 'vote_agreed' FROM votes WHERE goal_id = $1 AND done = $2`,
        [goalId, agreed, RULES.reputation.voteAgreed],
      );
      await client.query(
        `UPDATE users SET reputation = reputation + $3
          WHERE id IN (SELECT user_id FROM votes WHERE goal_id = $1 AND done = $2)`,
        [goalId, agreed, RULES.reputation.voteAgreed],
      );
    }
    return true;
  }
}
