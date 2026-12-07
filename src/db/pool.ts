import pg, { type Pool, type PoolClient } from 'pg';

export type Db = Pool;

/**
 * One connection pool for the whole app. Reusing connections is much faster
 * than opening a new one per request.
 */
export function createPool(connectionString: string): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'deadliner',
  });
  // An idle client can fail (e.g. the database restarted). Log it instead of crashing.
  pool.on('error', (err: Error) => console.error('Unexpected database pool error:', err.message));
  return pool;
}

/** Run `fn` inside a transaction: everything is committed together or rolled back. */
export async function transaction<T>(db: Db, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
