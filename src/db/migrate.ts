import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPool, transaction, type Db } from './pool.js';

/**
 * Minimal SQL migration runner.
 *
 * Every file in /migrations (0001_*.sql, 0002_*.sql, ...) is applied once, in order,
 * inside a transaction. Applied files are recorded in `schema_migrations`, so running
 * `npm run migrate` again only applies new files. The same command runs on the host.
 */
export const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'migrations',
);

// Any constant works; it prevents two deploys from migrating at the same time.
const LOCK_ID = 727_001;

export async function migrate(db: Db, dir = MIGRATIONS_DIR, log = console.log): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[\w-]+\.sql$/.test(f)).sort();

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

  const applied: string[] = [];
  const lock = await db.connect();
  try {
    await lock.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    const done = new Set(
      (await lock.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name),
    );

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path.join(dir, file), 'utf8');
      await transaction(db, async (client) => {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      });
      log(`  applied ${file}`);
      applied.push(file);
    }
  } finally {
    await lock.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    lock.release();
  }

  log(applied.length ? `Migrations done (${applied.length} applied).` : 'Database is up to date.');
  return applied;
}

// Run directly: `npm run migrate`
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }
  const db = createPool(url);
  migrate(db)
    .then(() => db.end())
    .catch(async (err: unknown) => {
      console.error('Migration failed:', err instanceof Error ? err.message : err);
      await db.end();
      process.exit(1);
    });
}
