import 'dotenv/config';
import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';
import { isPostgresUrl, sanitizeDatabaseUrl } from './src/lib/dbUrl.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../.env'), override: false });

const directUrl = sanitizeDatabaseUrl(process.env.DIRECT_URL);
const runtimeUrl = sanitizeDatabaseUrl(process.env.DATABASE_URL);
const sourceVar = directUrl ? 'DIRECT_URL' : 'DATABASE_URL';
const databaseUrl = directUrl || runtimeUrl;

if (databaseUrl !== undefined && !isPostgresUrl(databaseUrl)) {
  throw new Error(
    `INVALID_DATABASE_URL: ${sourceVar} must start with "postgresql://" or "postgres://" (got prefix "${databaseUrl.slice(0, 18)}").`,
  );
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: databaseUrl,
  },
});
