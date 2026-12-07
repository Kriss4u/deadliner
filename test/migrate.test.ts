import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { migrate } from '../src/db/migrate.js';
import type { Db } from '../src/db/pool.js';
import { createTestDb } from './helpers/db.js';

describe('migrations', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, () => {
  let db: Db;
  before(async () => {
    db = (await createTestDb())!;
  });
  after(async () => {
    await db?.end();
  });

  it('applies every migration once', async () => {
    const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name');
    assert.ok(rows.length > 0);
    assert.equal(rows[0]!.name, '0001_users.sql');
    assert.deepEqual(await migrate(db, undefined, () => {}), [], 'second run applies nothing');
  });

  it('creates the users table with case-insensitive unique logins', async () => {
    await db.query(
      `INSERT INTO users (github_id, github_login, github_created_at) VALUES (1, 'Octocat', now())`,
    );
    await assert.rejects(
      db.query(`INSERT INTO users (github_id, github_login, github_created_at) VALUES (2, 'octocat', now())`),
      (err: { code?: string }) => err.code === '23505',
    );
  });
});
