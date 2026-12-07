import type { Db } from '../db/pool.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export class EmailVerificationsRepo {
  constructor(private readonly db: Db) {}

  /** Creates a one-time token. Returns the raw token for the email link. */
  async create(userId: string, email: string, ttlMs: number): Promise<string> {
    const token = randomToken();
    await this.db.query(
      `INSERT INTO email_verifications (user_id, email, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
      [userId, email, sha256(token), ttlMs / 1000],
    );
    return token;
  }

  /** Marks the token as used (once) and returns who it belongs to. */
  async consume(token: string): Promise<{ userId: string; email: string } | null> {
    const { rows } = await this.db.query<{ user_id: string; email: string }>(
      `UPDATE email_verifications SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id, email`,
      [sha256(token)],
    );
    const row = rows[0];
    return row ? { userId: String(row.user_id), email: row.email } : null;
  }

  async latestPending(userId: string): Promise<string | null> {
    const { rows } = await this.db.query<{ email: string }>(
      `SELECT email FROM email_verifications
        WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    return rows[0]?.email ?? null;
  }
}
