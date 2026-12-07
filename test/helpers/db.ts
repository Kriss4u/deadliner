import { createPool, type Db } from '../../src/db/pool.js';
import { migrate } from '../../src/db/migrate.js';

/**
 * Integration tests use a separate database (TEST_DATABASE_URL in .env.test).
 * It is wiped and migrated from scratch, so never point it at real data.
 */
export async function createTestDb(): Promise<Db | null> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return null;
  const db = createPool(url);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db, undefined, () => {});
  return db;
}
