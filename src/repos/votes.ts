import type { Db } from '../db/pool.js';

export interface Vote {
  done: boolean;
  reason: string | null;
  createdAt: Date;
}

export class AlreadyVotedError extends Error {}

export class VotesRepo {
  constructor(private readonly db: Db) {}

  async cast(goalId: string, userId: string, done: boolean, reason: string | null): Promise<void> {
    try {
      await this.db.query('INSERT INTO votes (goal_id, user_id, done, reason) VALUES ($1, $2, $3, $4)', [
        goalId,
        userId,
        done,
        done ? null : reason,
      ]);
    } catch (err) {
      // 23505 = unique violation: one vote per person per goal
      if ((err as { code?: string }).code === '23505') throw new AlreadyVotedError();
      throw err;
    }
  }

  async find(goalId: string, userId: string): Promise<Vote | null> {
    const { rows } = await this.db.query(
      'SELECT done, reason, created_at FROM votes WHERE goal_id = $1 AND user_id = $2',
      [goalId, userId],
    );
    const row = rows[0];
    return row ? { done: row.done, reason: row.reason, createdAt: row.created_at } : null;
  }

  async tally(goalId: string): Promise<{ done: number; notDone: number }> {
    const { rows } = await this.db.query<{ done: string; not_done: string }>(
      `SELECT count(*) FILTER (WHERE done) AS done, count(*) FILTER (WHERE NOT done) AS not_done
         FROM votes WHERE goal_id = $1`,
      [goalId],
    );
    return { done: Number(rows[0]?.done ?? 0), notDone: Number(rows[0]?.not_done ?? 0) };
  }

  /** Reasons given with "not done" votes, without voter names. */
  async notDoneReasons(goalId: string): Promise<string[]> {
    const { rows } = await this.db.query<{ reason: string }>(
      'SELECT reason FROM votes WHERE goal_id = $1 AND NOT done ORDER BY created_at',
      [goalId],
    );
    return rows.map((r) => r.reason);
  }
}
