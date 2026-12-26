import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/cnc_command_test';

const parsed = new URL(testDatabaseUrl);
const dbName = parsed.pathname.replace(/^\//, '');

if (!dbName || !dbName.endsWith('_test')) {
  console.error(
    `Refusing to ensure test database "${dbName}": database name must end with "_test".`,
  );
  process.exit(1);
}

const adminUrl = new URL(testDatabaseUrl);
adminUrl.pathname = '/postgres';

async function ensureWithPg() {
  let pgModule;
  try {
    pgModule = await import('pg');
  } catch {
    return false;
  }

  const Client = pgModule.Client ?? pgModule.default?.Client;
  if (!Client) {
    return false;
  }

  const useSsl =
    process.env.DB_SSL === 'true' || /sslmode=require/i.test(testDatabaseUrl);
  const client = new Client({
    connectionString: adminUrl.toString(),
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  try {
    await client.connect();
    const res = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName],
    );
    if (res.rowCount === 0) {
      const escaped = dbName.replace(/"/g, '""');
      await client.query(`CREATE DATABASE "${escaped}"`);
      console.log(`Created test database "${dbName}".`);
    } else {
      console.log(`Test database "${dbName}" already exists.`);
    }
    return true;
  } finally {
    await client.end().catch(() => {});
  }
}

function ensureWithCli() {
  const escaped = dbName.replace(/"/g, '""');
  const checkSql = `SELECT 1 FROM pg_database WHERE datname = '${dbName.replace(/'/g, "''")}'`;

  try {
    const out = execFileSync(
      'psql',
      [adminUrl.toString(), '-tAc', checkSql],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();

    if (out === '1') {
      console.log(`Test database "${dbName}" already exists (via psql).`);
      return true;
    }

    execFileSync(
      'psql',
      [adminUrl.toString(), '-c', `CREATE DATABASE "${escaped}"`],
      { encoding: 'utf8', stdio: 'inherit' },
    );
    console.log(`Created test database "${dbName}" (via psql).`);
    return true;
  } catch {
    // Fallback to docker compose container if local psql is unavailable
  }

  const pgUser = decodeURIComponent(parsed.username || 'postgres');
  const out = execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      pgUser,
      '-d',
      'postgres',
      '-tAc',
      checkSql,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();

  if (out === '1') {
    console.log(`Test database "${dbName}" already exists (via docker compose).`);
    return true;
  }

  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      pgUser,
      '-d',
      'postgres',
      '-c',
      `CREATE DATABASE "${escaped}"`,
    ],
    { encoding: 'utf8', stdio: 'inherit' },
  );
  console.log(`Created test database "${dbName}" (via docker compose).`);
  return true;
}

try {
  const done = await ensureWithPg();
  if (!done) {
    ensureWithCli();
  }
} catch (error) {
  console.error('Failed to ensure test database:', error);
  process.exit(1);
}
