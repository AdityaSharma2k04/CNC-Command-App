import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/cnc_command_test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @cnc/api start',
      url: 'http://localhost:4000/health',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: '4000',
        NODE_ENV: 'test',
        ENABLE_TEST_ROUTES: 'true',
        DATABASE_URL: testDatabaseUrl,
        DIRECT_URL: testDatabaseUrl,
        TEST_DATABASE_URL: testDatabaseUrl,
        PUBLIC_API_URL: 'http://localhost:4000',
        CORS_ORIGINS: 'http://localhost:4173,http://localhost:5173',
        JWT_SECRET:
          process.env.JWT_SECRET ||
          'e2e-test-jwt-secret-must-be-at-least-32-chars',
        UPLOAD_SIGNING_SECRET:
          process.env.UPLOAD_SIGNING_SECRET ||
          'e2e-test-upload-secret-must-be-at-least-32-chars',
      },
    },
    {
      command: 'pnpm --filter @cnc/web preview --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
