import type { Db } from '../db/pool.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { toUser, type User } from './users.js';

export type SessionStage = 'mfa' | 'full';

export interface Session {
  id: string;
  stage: SessionStage;
  csrfToken: string;
  mfaAttempts: number;
  lastSeenAt: Date;
  expiresAt: Date;
}

export interface NewSession {
  /** The raw token goes into the cookie; only its hash is stored. */
  token: string;
  session: Session;
}

export class SessionsRepo {
  constructor(private readonly db: Db) {}

  async create(userId: string, stage: SessionStage, ttlMs: number, userAgent?: string): Promise<NewSession> {
    const token = randomToken();
    const { rows } = await this.db.query(
      `INSERT INTO sessions (token_hash, user_id, stage, csrf_token, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(secs => $6))
       RETURNING id, stage, csrf_token, mfa_attempts, last_seen_at, expires_at`,
      [sha256(token), userId, stage, randomToken(24), userAgent?.slice(0, 300) ?? null, ttlMs / 1000],
    );
    return { token, session: toSession(rows[0]) };
  }

  /** Finds a valid session and its user in one query. */
  async findByToken(token: string): Promise<{ session: Session; user: User } | null> {
    const { rows } = await this.db.query(
      `SELECT s.id AS s_id, s.stage AS s_stage, s.csrf_token AS s_csrf_token,
              s.mfa_attempts AS s_mfa_attempts, s.last_seen_at AS s_last_seen_at,
              s.expires_at AS s_expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha256(token)],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      session: toSession({
        id: row.s_id,
        stage: row.s_stage,
        csrf_token: row.s_csrf_token,
        mfa_attempts: row.s_mfa_attempts,
        last_seen_at: row.s_last_seen_at,
        expires_at: row.s_expires_at,
      }),
      user: toUser(row),
    };
  }

  async touch(id: string): Promise<void> {
    await this.db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [id]);
  }

  async recordMfaFailure(id: string): Promise<number> {
    const { rows } = await this.db.query<{ mfa_attempts: number }>(
      'UPDATE sessions SET mfa_attempts = mfa_attempts + 1 WHERE id = $1 RETURNING mfa_attempts',
      [id],
    );
    return rows[0]?.mfa_attempts ?? Number.POSITIVE_INFINITY;
  }

  async delete(id: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE id = $1', [id]);
  }

  /** Signs the user out everywhere, optionally keeping the current session. */
  async deleteAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
    const { rowCount } = await this.db.query(
      'DELETE FROM sessions WHERE user_id = $1 AND ($2::bigint IS NULL OR id <> $2)',
      [userId, exceptSessionId ?? null],
    );
    return rowCount ?? 0;
  }

  async countForUser(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      `SELECT count(*) AS n FROM sessions WHERE user_id = $1 AND stage = 'full' AND expires_at > now()`,
      [userId],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async deleteExpired(): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE expires_at <= now()');
  }
}

function toSession(row: {
  id: string | number;
  stage: SessionStage;
  csrf_token: string;
  mfa_attempts: number;
  last_seen_at: Date;
  expires_at: Date;
}): Session {
  return {
    id: String(row.id),
    stage: row.stage,
    csrfToken: row.csrf_token,
    mfaAttempts: row.mfa_attempts,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
  };
}
