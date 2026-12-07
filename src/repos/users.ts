import type { Db } from '../db/pool.js';
import type { GitHubProfile } from '../services/github.js';

export interface User {
  id: string;
  githubId: string;
  login: string;
  displayName: string | null;
  avatarUrl: string | null;
  githubCreatedAt: Date;
  githubPublicRepos: number;
  email: string | null;
  emailVerifiedAt: Date | null;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
  totpLastUsedStep: number | null;
  rulesAcceptedAt: Date | null;
  onboardingCompletedAt: Date | null;
  reputation: number;
  currentStreak: number;
  bestStreak: number;
  createdAt: Date;
}

interface UserRow {
  id: string;
  github_id: string;
  github_login: string;
  display_name: string | null;
  avatar_url: string | null;
  github_created_at: Date;
  github_public_repos: number;
  email: string | null;
  email_verified_at: Date | null;
  totp_secret_enc: string | null;
  totp_enabled_at: Date | null;
  totp_last_used_step: string | null;
  rules_accepted_at: Date | null;
  onboarding_completed_at: Date | null;
  reputation: number;
  current_streak: number;
  best_streak: number;
  created_at: Date;
}

export function toUser(row: UserRow): User {
  return {
    id: String(row.id),
    githubId: String(row.github_id),
    login: row.github_login,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    githubCreatedAt: row.github_created_at,
    githubPublicRepos: row.github_public_repos,
    email: row.email,
    emailVerifiedAt: row.email_verified_at,
    totpSecretEnc: row.totp_secret_enc,
    totpEnabledAt: row.totp_enabled_at,
    totpLastUsedStep: row.totp_last_used_step === null ? null : Number(row.totp_last_used_step),
    rulesAcceptedAt: row.rules_accepted_at,
    onboardingCompletedAt: row.onboarding_completed_at,
    reputation: row.reputation,
    currentStreak: row.current_streak,
    bestStreak: row.best_streak,
    createdAt: row.created_at,
  };
}

export class UsersRepo {
  constructor(private readonly db: Db) {}

  async findById(id: string): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findByGithubId(githubId: number): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>('SELECT * FROM users WHERE github_id = $1', [githubId]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async findByLogin(login: string): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>('SELECT * FROM users WHERE github_login = $1', [login]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  /** Refresh profile data on every sign-in, GitHub is the source of truth for it. */
  async updateFromGitHub(id: string, profile: GitHubProfile): Promise<User> {
    const { rows } = await this.db.query<UserRow>(
      `UPDATE users
          SET github_login = $2, display_name = $3, avatar_url = $4,
              github_public_repos = $5, updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, profile.login, profile.name, profile.avatarUrl, profile.publicRepos],
    );
    return toUser(rows[0]!);
  }

  async createFromGitHub(profile: GitHubProfile, signupIpHash: Buffer): Promise<User> {
    const { rows } = await this.db.query<UserRow>(
      `INSERT INTO users (github_id, github_login, display_name, avatar_url,
                          github_created_at, github_public_repos, signup_ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        profile.id,
        profile.login,
        profile.name,
        profile.avatarUrl,
        profile.createdAt,
        profile.publicRepos,
        signupIpHash,
      ],
    );
    return toUser(rows[0]!);
  }

  async countRecentSignupsFromIp(ipHash: Buffer, hours = 24): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      `SELECT count(*) AS n FROM users
        WHERE signup_ip_hash = $1 AND created_at > now() - make_interval(hours => $2)`,
      [ipHash, hours],
    );
    return Number(rows[0]?.n ?? 0);
  }

  async isEmailTaken(email: string, exceptUserId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      'SELECT 1 FROM users WHERE email = $1 AND id <> $2 AND email_verified_at IS NOT NULL',
      [email, exceptUserId],
    );
    return rows.length > 0;
  }

  async setVerifiedEmail(id: string, email: string): Promise<void> {
    await this.db.query(
      'UPDATE users SET email = $2, email_verified_at = now(), updated_at = now() WHERE id = $1',
      [id, email],
    );
  }

  /** Store a not-yet-confirmed TOTP secret during 2FA setup. */
  async setPendingTotpSecret(id: string, secretEnc: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET totp_secret_enc = $2, totp_enabled_at = NULL, updated_at = now()
        WHERE id = $1`,
      [id, secretEnc],
    );
  }

  async enableTotp(id: string, usedStep: number): Promise<void> {
    await this.db.query(
      `UPDATE users SET totp_enabled_at = now(), totp_last_used_step = $2, updated_at = now()
        WHERE id = $1`,
      [id, usedStep],
    );
  }

  async setTotpLastUsedStep(id: string, step: number): Promise<void> {
    await this.db.query('UPDATE users SET totp_last_used_step = $2 WHERE id = $1', [id, step]);
  }

  async acceptRules(id: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET rules_accepted_at = now(),
              onboarding_completed_at = coalesce(onboarding_completed_at, now()),
              updated_at = now()
        WHERE id = $1`,
      [id],
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.query('DELETE FROM users WHERE id = $1', [id]);
  }
}
