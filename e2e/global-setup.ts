import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export default async function globalSetup(): Promise<void> {
  const rootDir = process.cwd();
  const envPath = resolve(rootDir, '.env');
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }

  const testDbUrl =
    process.env.TEST_DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/cnc_command_test';

  const parsed = new URL(testDbUrl);
  const dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `UNSAFE_TEST_DATABASE: Refusing Playwright global setup on "${dbName}". Name must end with "_test".`,
    );
  }

  const envVars: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testDbUrl,
    DIRECT_URL: testDbUrl,
    TEST_DATABASE_URL: testDbUrl,
  };

  const apiDir = resolve(rootDir, 'apps/api');

  const runPnpm = (cmdArgs: string[]): void => {
    if (process.platform === 'win32') {
      execFileSync('cmd.exe', ['/d', '/s', '/c', `pnpm ${cmdArgs.join(' ')}`], {
        cwd: apiDir,
        env: envVars,
        stdio: 'inherit',
      });
    } else {
      execFileSync('pnpm', cmdArgs, {
        cwd: apiDir,
        env: envVars,
        stdio: 'inherit',
      });
    }
  };

  runPnpm(['exec', 'prisma', 'migrate', 'deploy']);
  runPnpm(['exec', 'tsx', 'src/test/resetCli.ts']);
  runPnpm(['exec', 'tsx', 'prisma/seed.ts']);
}
