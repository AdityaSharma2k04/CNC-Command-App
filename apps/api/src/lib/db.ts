import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { isPostgresUrl, sanitizeDatabaseUrl } from './dbUrl.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Load apps/api/.env first, then monorepo root .env (../../../../.env), never overriding injected env vars
loadEnv({ path: resolve(__dirname, '../../.env'), override: false });
loadEnv({ path: resolve(__dirname, '../../../../.env'), override: false });

export function shouldUseDatabaseSsl(connectionString: string): boolean {
  return (
    process.env.DB_SSL === 'true' || /sslmode=require/i.test(connectionString)
  );
}

export function createPgPool(connectionString?: string): pg.Pool {
  const url = sanitizeDatabaseUrl(connectionString ?? process.env.DATABASE_URL);
  if (!url) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!isPostgresUrl(url)) {
    throw new Error(
      `INVALID_DATABASE_URL: DATABASE_URL must start with "postgresql://" or "postgres://" (got prefix "${url.slice(0, 18)}").`,
    );
  }
  const useSsl = shouldUseDatabaseSsl(url);
  return new pg.Pool({
    connectionString: url,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });
}

export function createPrismaClient(connectionString?: string): {
  pool: pg.Pool;
  prisma: PrismaClient;
} {
  const pool = createPgPool(connectionString);
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  return { pool, prisma };
}

const defaultInstance = createPrismaClient();

export const pool = defaultInstance.pool;
export const prisma = defaultInstance.prisma;
