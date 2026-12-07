import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import { deriveKey } from './lib/crypto.js';
import { EmailVerificationsRepo } from './repos/email-verifications.js';
import { GoalsRepo } from './repos/goals.js';
import { RecoveryCodesRepo } from './repos/recovery-codes.js';
import { SessionsRepo } from './repos/sessions.js';
import { UsersRepo } from './repos/users.js';
import { VotesRepo } from './repos/votes.js';
import { GitHubOAuth } from './services/github.js';
import { GitHubRepos } from './services/github-repos.js';
import { GoalLifecycle } from './services/lifecycle.js';
import { OutboxMailer, ResendMailer, type Mailer } from './services/mailer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Everything the routes need, created in one place.
 * Tests pass their own versions (fake GitHub, in-memory mailer) via `overrides`.
 */
export interface Deps {
  config: Config;
  db: Db;
  users: UsersRepo;
  sessions: SessionsRepo;
  emailVerifications: EmailVerificationsRepo;
  recoveryCodes: RecoveryCodesRepo;
  goals: GoalsRepo;
  votes: VotesRepo;
  lifecycle: GoalLifecycle;
  github: GitHubOAuth;
  githubRepos: GitHubRepos;
  mailer: Mailer;
  keys: { totp: Buffer; ip: Buffer };
}

export function createDeps(config: Config, db: Db, overrides: Partial<Deps> = {}): Deps {
  return {
    config,
    db,
    users: new UsersRepo(db),
    sessions: new SessionsRepo(db),
    emailVerifications: new EmailVerificationsRepo(db),
    recoveryCodes: new RecoveryCodesRepo(db),
    goals: new GoalsRepo(db),
    votes: new VotesRepo(db),
    lifecycle: new GoalLifecycle(db),
    github: new GitHubOAuth({
      clientId: config.GITHUB_CLIENT_ID,
      clientSecret: config.GITHUB_CLIENT_SECRET,
      redirectUri: new URL('/auth/github/callback', config.APP_URL).toString(),
    }),
    githubRepos: new GitHubRepos(),
    mailer: config.RESEND_API_KEY
      ? new ResendMailer(config.RESEND_API_KEY, config.MAIL_FROM)
      : new OutboxMailer(config.NODE_ENV === 'test' ? null : path.join(ROOT, 'var', 'mail')),
    keys: {
      totp: deriveKey(config.APP_SECRET, 'totp-secret-encryption'),
      ip: deriveKey(config.APP_SECRET, 'ip-hashing'),
    },
    ...overrides,
  };
}
