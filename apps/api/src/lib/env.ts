import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { isPostgresUrl, sanitizeDatabaseUrl } from './dbUrl.js';

export { sanitizeDatabaseUrl };

const __dirname = dirname(fileURLToPath(import.meta.url));
// Load apps/api/.env first, then monorepo root .env (../../../../.env), never overriding injected env vars
loadEnv({ path: resolve(__dirname, '../../.env'), override: false });
loadEnv({ path: resolve(__dirname, '../../../../.env'), override: false });

const SanitizedDatabaseUrlSchema = z.preprocess(
  (val) => (typeof val === 'string' ? sanitizeDatabaseUrl(val) : val),
  z
    .string()
    .min(1)
    .refine(
      isPostgresUrl,
      'Must start with "postgresql://" or "postgres://".',
    ),
);

const OptionalSanitizedDatabaseUrlSchema = z.preprocess(
  (val) => (typeof val === 'string' ? sanitizeDatabaseUrl(val) : val),
  z.string().min(1).optional(),
);

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  DATABASE_URL: SanitizedDatabaseUrlSchema,
  DIRECT_URL: OptionalSanitizedDatabaseUrlSchema,
  TEST_DATABASE_URL: OptionalSanitizedDatabaseUrlSchema,
  DB_SSL: z.enum(['true', 'false']).default('false'),
  JWT_SECRET: z.string().optional(),
  UPLOAD_SIGNING_SECRET: z.string().optional(),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:4173'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z
    .string()
    .default('CNC Command <noreply@cnccommand.local>'),
  ENABLE_TEST_ROUTES: z.enum(['true', 'false']).default('false'),
});

export interface ValidatedEnv {
  PORT: number;
  NODE_ENV: 'development' | 'test' | 'production';
  PUBLIC_API_URL: string;
  DATABASE_URL: string;
  DIRECT_URL: string;
  TEST_DATABASE_URL?: string;
  DB_SSL: boolean;
  JWT_SECRET: string;
  UPLOAD_SIGNING_SECRET: string;
  CORS_ORIGINS: string[];
  STORAGE_DRIVER: 'local' | 's3';
  S3_BUCKET?: string;
  S3_REGION?: string;
  S3_ENDPOINT?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT: number;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM: string;
  ENABLE_TEST_ROUTES: boolean;
}

const DEV_JWT_FALLBACK = 'dev-only-jwt-secret-change-me-at-least-32-chars';
const DEV_UPLOAD_FALLBACK = 'dev-only-upload-secret-change-me-at-least-32-chars';

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validates environment variables according to Spec v2.2 Section 10 item 15.
 * Refuses production boot if JWT_SECRET or UPLOAD_SIGNING_SECRET is missing or < 32 chars,
 * or if STORAGE_DRIVER === 's3' and any required S3 credential is missing.
 */
export function validateEnv(
  raw: Record<string, string | undefined>,
): ValidatedEnv {
  const parsed = EnvSchema.parse({
    PORT: nonEmpty(raw.PORT),
    NODE_ENV: nonEmpty(raw.NODE_ENV),
    PUBLIC_API_URL: nonEmpty(raw.PUBLIC_API_URL),
    DATABASE_URL: raw.DATABASE_URL,
    DIRECT_URL: raw.DIRECT_URL,
    TEST_DATABASE_URL: raw.TEST_DATABASE_URL,
    DB_SSL: nonEmpty(raw.DB_SSL),
    JWT_SECRET: nonEmpty(raw.JWT_SECRET),
    UPLOAD_SIGNING_SECRET: nonEmpty(raw.UPLOAD_SIGNING_SECRET),
    CORS_ORIGINS: nonEmpty(raw.CORS_ORIGINS),
    STORAGE_DRIVER: nonEmpty(raw.STORAGE_DRIVER),
    S3_BUCKET: nonEmpty(raw.S3_BUCKET),
    S3_REGION: nonEmpty(raw.S3_REGION),
    S3_ENDPOINT: nonEmpty(raw.S3_ENDPOINT),
    S3_ACCESS_KEY_ID: nonEmpty(raw.S3_ACCESS_KEY_ID),
    S3_SECRET_ACCESS_KEY: nonEmpty(raw.S3_SECRET_ACCESS_KEY),
    SMTP_HOST: nonEmpty(raw.SMTP_HOST),
    SMTP_PORT: nonEmpty(raw.SMTP_PORT),
    SMTP_USER: nonEmpty(raw.SMTP_USER),
    SMTP_PASS: nonEmpty(raw.SMTP_PASS),
    SMTP_FROM: nonEmpty(raw.SMTP_FROM),
    ENABLE_TEST_ROUTES: nonEmpty(raw.ENABLE_TEST_ROUTES),
  });

  if (parsed.NODE_ENV === 'production') {
    if (!parsed.JWT_SECRET || parsed.JWT_SECRET.length < 32) {
      throw new Error(
        'ENV_VALIDATION_ERROR: JWT_SECRET must be set and at least 32 characters in production.',
      );
    }
    if (
      !parsed.UPLOAD_SIGNING_SECRET ||
      parsed.UPLOAD_SIGNING_SECRET.length < 32
    ) {
      throw new Error(
        'ENV_VALIDATION_ERROR: UPLOAD_SIGNING_SECRET must be set and at least 32 characters in production.',
      );
    }
    if (parsed.STORAGE_DRIVER === 's3') {
      const missing: string[] = [];
      if (!parsed.S3_BUCKET) missing.push('S3_BUCKET');
      if (!parsed.S3_REGION) missing.push('S3_REGION');
      if (!parsed.S3_ACCESS_KEY_ID) missing.push('S3_ACCESS_KEY_ID');
      if (!parsed.S3_SECRET_ACCESS_KEY) missing.push('S3_SECRET_ACCESS_KEY');
      if (missing.length > 0) {
        throw new Error(
          `ENV_VALIDATION_ERROR: Missing required S3 settings in production: ${missing.join(', ')}`,
        );
      }
    }
  }

  return {
    PORT: parsed.PORT,
    NODE_ENV: parsed.NODE_ENV,
    PUBLIC_API_URL: parsed.PUBLIC_API_URL.replace(/\/+$/, ''),
    DATABASE_URL: parsed.DATABASE_URL,
    DIRECT_URL: parsed.DIRECT_URL ?? parsed.DATABASE_URL,
    TEST_DATABASE_URL: parsed.TEST_DATABASE_URL,
    DB_SSL: parsed.DB_SSL === 'true',
    JWT_SECRET: parsed.JWT_SECRET ?? DEV_JWT_FALLBACK,
    UPLOAD_SIGNING_SECRET: parsed.UPLOAD_SIGNING_SECRET ?? DEV_UPLOAD_FALLBACK,
    CORS_ORIGINS: parsed.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0),
    STORAGE_DRIVER: parsed.STORAGE_DRIVER,
    S3_BUCKET: parsed.S3_BUCKET,
    S3_REGION: parsed.S3_REGION,
    S3_ENDPOINT: parsed.S3_ENDPOINT,
    S3_ACCESS_KEY_ID: parsed.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: parsed.S3_SECRET_ACCESS_KEY,
    SMTP_HOST: parsed.SMTP_HOST,
    SMTP_PORT: parsed.SMTP_PORT,
    SMTP_USER: parsed.SMTP_USER,
    SMTP_PASS: parsed.SMTP_PASS,
    SMTP_FROM: parsed.SMTP_FROM,
    ENABLE_TEST_ROUTES: parsed.ENABLE_TEST_ROUTES === 'true',
  };
}

let cachedEnv: ValidatedEnv | null = null;

export function getEnv(): ValidatedEnv {
  if (!cachedEnv) {
    cachedEnv = validateEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export const env = getEnv();
