import type { Db } from '../db/pool.js';
import { transaction } from '../db/pool.js';
import { base32Encode } from '../lib/totp.js';
import { randomBytes } from 'node:crypto';
import { sha256 } from '../lib/crypto.js';

/** Recovery codes look like `k4f9x-2mq7a`: easy to type, 50 bits of entropy each. */
export function generateRecoveryCode(): string {
  const raw = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

export function normalizeRecoveryCode(input: string): string {
  return input.toLowerCase().replace(/[^a-z2-7]/g, '');
}

export function looksLikeRecoveryCode(input: string): boolean {
  return normalizeRecoveryCode(input).length === 10;
}

export class RecoveryCodesRepo {
  constructor(private readonly db: Db) {}

  /** Replaces all codes of the user with fresh ones and returns them (shown once). */
  async regenerate(userId: string, count: number): Promise<string[]> {
    const codes = Array.from({ length: count }, generateRecoveryCode);
    await transaction(this.db, async (client) => {
      await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
      for (const code of codes) {
        await client.query('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)', [
          userId,
          sha256(normalizeRecoveryCode(code)),
        ]);
      }
    });
    return codes;
  }

  /** Uses up a code. Each code works only once. */
  async consume(userId: string, input: string): Promise<boolean> {
    const { rows } = await this.db.query(
      `UPDATE recovery_codes SET used_at = now()
        WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
        RETURNING id`,
      [userId, sha256(normalizeRecoveryCode(input))],
    );
    return rows.length > 0;
  }

  async countRemaining(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      'SELECT count(*) AS n FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );
    return Number(rows[0]?.n ?? 0);
  }
}
