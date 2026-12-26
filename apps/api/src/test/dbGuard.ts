import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../.env'), override: false });
loadEnv({ path: resolve(__dirname, '../../../../.env'), override: false });

function parseDatabaseName(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error(
      `UNSAFE_TEST_DATABASE: Invalid database connection URL provided.`,
    );
  }
  const dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  return dbName;
}

/**
 * Validates that the given URL (or process.env.TEST_DATABASE_URL) points to a
 * database whose name ends with "_test", then assigns BOTH process.env.DATABASE_URL
 * and process.env.DIRECT_URL to that URL. Throws immediately if unsafe.
 */
export function assertSafeTestDatabase(url?: string): string {
  const candidateUrl = url ?? process.env.TEST_DATABASE_URL;
  if (!candidateUrl || candidateUrl.trim().length === 0) {
    throw new Error(
      'UNSAFE_TEST_DATABASE: TEST_DATABASE_URL is not set. Refusing to run test database operation.',
    );
  }

  const dbName = parseDatabaseName(candidateUrl);
  if (!dbName || !dbName.endsWith('_test')) {
    throw new Error(
      `UNSAFE_TEST_DATABASE: Refusing to operate on database "${dbName}". Test database name must end with "_test".`,
    );
  }

  process.env.DATABASE_URL = candidateUrl;
  process.env.DIRECT_URL = candidateUrl;
  return dbName;
}

/**
 * Truncates all public tables (except _prisma_migrations) in the test database.
 * Enforces the "_test" database-name guard both on the URL and on PostgreSQL's
 * reported current_database() before executing TRUNCATE.
 */
export async function resetTestDatabase(url?: string): Promise<void> {
  const candidateUrl = url ?? process.env.TEST_DATABASE_URL;
  assertSafeTestDatabase(candidateUrl);

  const useSsl =
    process.env.DB_SSL === 'true' ||
    /sslmode=require/i.test(candidateUrl ?? '');
  const pool = new pg.Pool({
    connectionString: candidateUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const dbCheck = await pool.query<{ db: string }>(
      'SELECT current_database() AS db',
    );
    const activeDb = dbCheck.rows[0]?.db ?? '';
    if (!activeDb.endsWith('_test')) {
      throw new Error(
        `UNSAFE_TEST_DATABASE: Connected database "${activeDb}" does not end with "_test". Aborting reset.`,
      );
    }

    const tablesRes = await pool.query<{ tablename: string }>(
      `SELECT tablename
       FROM pg_tables
       WHERE schemaname = 'public'
         AND tablename <> '_prisma_migrations'
       ORDER BY tablename`,
    );

    if (tablesRes.rows.length === 0) {
      return;
    }

    const quotedTables = tablesRes.rows
      .map((row) => `"${row.tablename.replace(/"/g, '""')}"`)
      .join(', ');

    await pool.query(`TRUNCATE TABLE ${quotedTables} RESTART IDENTITY CASCADE`);
  } finally {
    await pool.end();
  }
}
