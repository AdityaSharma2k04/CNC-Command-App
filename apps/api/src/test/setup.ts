import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeTestDatabase } from './dbGuard.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../../.env'), override: false });
loadEnv({ path: resolve(__dirname, '../../../.env'), override: false });

process.env.NODE_ENV = 'test';
process.env.ENABLE_TEST_ROUTES = 'true';

// Must run BEFORE any Prisma client import (Spec Section 10 item 8)
assertSafeTestDatabase(process.env.TEST_DATABASE_URL);
