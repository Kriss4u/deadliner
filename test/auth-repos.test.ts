import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { Db } from '../src/db/pool.js';
import { EmailVerificationsRepo } from '../src/repos/email-verifications.js';
import { RecoveryCodesRepo } from '../src/repos/recovery-codes.js';
import { SessionsRepo } from '../src/repos/sessions.js';
import { UsersRepo, type User } from '../src/repos/users.js';
import { createTestDb } from './helpers/db.js';

const HOUR = 3_600_000;

describe('auth repositories', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, () => {
  let db: Db;
  let users: UsersRepo;
  let user: User;

  before(async () => {
    db = (await createTestDb())!;
    users = new UsersRepo(db);
    user = await users.createFromGitHub(
      {
        id: 101,
        login: 'octocat',
        name: 'Octo',
        avatarUrl: 'https://avatars.githubusercontent.com/u/101',
        createdAt: new Date('2015-01-01T00:00:00Z'),
        publicRepos: 5,
      },
      createHash('sha256').update('1.2.3.4').digest(),
    );
  });
  after(async () => {
    await db?.end();
  });

  it('creates users from GitHub and counts signups per IP', async () => {
    assert.equal(user.login, 'octocat');
    assert.equal(user.githubCreatedAt.toISOString(), '2015-01-01T00:00:00.000Z');
    assert.equal(
      await users.countRecentSignupsFromIp(createHash('sha256').update('1.2.3.4').digest()),
      1,
    );
    const updated = await users.updateFromGitHub(user.id, {
      id: 101,
      login: 'OctoCat2',
      name: null,
      avatarUrl: 'x',
      createdAt: new Date(),
      publicRepos: 6,
    });
    assert.equal(updated.login, 'OctoCat2');
    assert.equal(updated.githubPublicRepos, 6);
    assert.equal((await users.findByLogin('octocat2'))?.id, user.id, 'logins are case-insensitive');
  });

  it('stores sessions by token hash and finds them with the user', async () => {
    const sessions = new SessionsRepo(db);
    const { token, session } = await sessions.create(user.id, 'full', HOUR, 'test-agent');
    const found = await sessions.findByToken(token);
    assert.equal(found?.session.id, session.id);
    assert.equal(found?.user.id, user.id);
    assert.equal(await sessions.findByToken(token + 'x'), null);

    const stored = await db.query('SELECT token_hash FROM sessions WHERE id = $1', [session.id]);
    assert.notEqual(String(stored.rows[0].token_hash), token, 'raw token is not stored');

    assert.equal(await sessions.recordMfaFailure(session.id), 1);
    const other = await sessions.create(user.id, 'full', HOUR);
    assert.equal(await sessions.deleteAllForUser(user.id, session.id), 1);
    assert.equal(await sessions.findByToken(other.token), null);
    assert.ok(await sessions.findByToken(token));
  });

  it('ignores expired sessions', async () => {
    const sessions = new SessionsRepo(db);
    const { token } = await sessions.create(user.id, 'full', -1000);
    assert.equal(await sessions.findByToken(token), null);
  });

  it('uses email verification tokens once', async () => {
    const repo = new EmailVerificationsRepo(db);
    const token = await repo.create(user.id, 'me@example.com', HOUR);
    assert.equal(await repo.latestPending(user.id), 'me@example.com');
    assert.deepEqual(await repo.consume(token), { userId: user.id, email: 'me@example.com' });
    assert.equal(await repo.consume(token), null, 'second use fails');
    const expired = await repo.create(user.id, 'me@example.com', -1000);
    assert.equal(await repo.consume(expired), null);
  });

  it('regenerates and consumes recovery codes', async () => {
    const repo = new RecoveryCodesRepo(db);
    const codes = await repo.regenerate(user.id, 10);
    assert.equal(codes.length, 10);
    assert.match(codes[0]!, /^[a-z2-7]{5}-[a-z2-7]{5}$/);
    assert.ok(await repo.consume(user.id, codes[0]!.toUpperCase().replace('-', ' ')));
    assert.ok(!(await repo.consume(user.id, codes[0]!)), 'each code works once');
    assert.equal(await repo.countRemaining(user.id), 9);
    await repo.regenerate(user.id, 10);
    assert.ok(!(await repo.consume(user.id, codes[1]!)), 'old codes are invalidated');
  });

  it('deleting a user removes their sessions and codes', async () => {
    const victim = await users.createFromGitHub(
      { id: 202, login: 'gone', name: null, avatarUrl: 'x', createdAt: new Date(), publicRepos: 0 },
      Buffer.alloc(32),
    );
    const sessions = new SessionsRepo(db);
    const { token } = await sessions.create(victim.id, 'full', HOUR);
    await new RecoveryCodesRepo(db).regenerate(victim.id, 3);
    await users.delete(victim.id);
    assert.equal(await sessions.findByToken(token), null);
    const left = await db.query('SELECT count(*)::int AS n FROM recovery_codes WHERE user_id = $1', [victim.id]);
    assert.equal(left.rows[0].n, 0);
  });
});
