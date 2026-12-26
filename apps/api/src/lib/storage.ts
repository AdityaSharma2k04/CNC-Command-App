import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getEnv } from './env.js';
import { HttpError } from './http.js';

export const SIGNED_URL_TTL_SECONDS = 3600;

export interface StorageProvider {
  save(buffer: Uint8Array, key: string, mimeType: string): Promise<string>;
  getSignedReadUrl(key: string, ttlSeconds?: number): Promise<string>;
  delete(key: string): Promise<void>;
}

const LOCAL_UPLOAD_ROOT = resolve(process.cwd(), 'uploads');

/**
 * Strictly validates storage keys to block path traversal, backslashes, null bytes,
 * and leading slashes (Spec v2.2 Section 10 item 13).
 */
export function validateStorageKey(rawKey: string): string {
  if (!rawKey || rawKey.trim().length === 0) {
    throw new HttpError(403, 'INVALID_STORAGE_KEY', 'Storage key is empty.');
  }
  if (rawKey.includes('\0')) {
    throw new HttpError(
      403,
      'INVALID_STORAGE_KEY',
      'Storage key contains null byte.',
    );
  }
  if (rawKey.includes('\\')) {
    throw new HttpError(
      403,
      'INVALID_STORAGE_KEY',
      'Storage key must not contain backslashes.',
    );
  }
  if (rawKey.startsWith('/')) {
    throw new HttpError(
      403,
      'INVALID_STORAGE_KEY',
      'Storage key must not start with "/".',
    );
  }
  if (rawKey.includes('..')) {
    throw new HttpError(
      403,
      'INVALID_STORAGE_KEY',
      'Storage key must not contain path traversal segments.',
    );
  }

  // Ensure resolved path remains strictly inside LOCAL_UPLOAD_ROOT
  const resolved = resolve(LOCAL_UPLOAD_ROOT, rawKey);
  const rel = relative(LOCAL_UPLOAD_ROOT, resolved);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new HttpError(
      403,
      'INVALID_STORAGE_KEY',
      'Storage key escapes upload directory.',
    );
  }

  return rawKey;
}

export function resolveLocalUploadPath(rawKey: string): string {
  const safeKey = validateStorageKey(rawKey);
  return resolve(LOCAL_UPLOAD_ROOT, safeKey);
}

export function signLocalStorageKey(key: string, expUnixSeconds: number): string {
  const secret = getEnv().UPLOAD_SIGNING_SECRET;
  return createHmac('sha256', secret)
    .update(`${key}:${expUnixSeconds}`)
    .digest('hex');
}

export function verifyLocalStorageSignature(
  rawKey: string,
  expParam: string | undefined,
  sigParam: string | undefined,
): string {
  const safeKey = validateStorageKey(rawKey);
  if (!expParam || !sigParam) {
    throw new HttpError(
      403,
      'INVALID_SIGNATURE',
      'Missing exp or sig query parameters.',
    );
  }
  if (!/^\d+$/.test(expParam)) {
    throw new HttpError(403, 'INVALID_SIGNATURE', 'Invalid exp parameter.');
  }
  const exp = Number(expParam);
  const nowSec = Math.floor(Date.now() / 1000);
  if (exp < nowSec) {
    throw new HttpError(403, 'SIGNATURE_EXPIRED', 'Signed upload URL expired.');
  }

  const expected = signLocalStorageKey(safeKey, exp);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(sigParam, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new HttpError(403, 'INVALID_SIGNATURE', 'Invalid URL signature.');
  }

  return safeKey;
}

class LocalStorageProvider implements StorageProvider {
  async save(buffer: Uint8Array, key: string): Promise<string> {
    const filePath = resolveLocalUploadPath(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, buffer);
    return key;
  }

  async getSignedReadUrl(
    key: string,
    ttlSeconds: number = SIGNED_URL_TTL_SECONDS,
  ): Promise<string> {
    const safeKey = validateStorageKey(key);
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = signLocalStorageKey(safeKey, exp);
    const base = getEnv().PUBLIC_API_URL;
    return `${base}/api/uploads/signed?key=${encodeURIComponent(safeKey)}&exp=${exp}&sig=${sig}`;
  }

  async delete(key: string): Promise<void> {
    const filePath = resolveLocalUploadPath(key);
    await rm(filePath, { force: true });
  }
}

class S3StorageProvider implements StorageProvider {
  private client: S3Client | null = null;

  private getClient(): { client: S3Client; bucket: string } {
    const cfg = getEnv();
    if (
      !cfg.S3_BUCKET ||
      !cfg.S3_REGION ||
      !cfg.S3_ACCESS_KEY_ID ||
      !cfg.S3_SECRET_ACCESS_KEY
    ) {
      throw new Error('S3 storage credentials are not configured.');
    }
    if (!this.client) {
      this.client = new S3Client({
        region: cfg.S3_REGION,
        endpoint: cfg.S3_ENDPOINT,
        credentials: {
          accessKeyId: cfg.S3_ACCESS_KEY_ID,
          secretAccessKey: cfg.S3_SECRET_ACCESS_KEY,
        },
        forcePathStyle: Boolean(cfg.S3_ENDPOINT),
      });
    }
    return { client: this.client, bucket: cfg.S3_BUCKET };
  }

  async save(
    buffer: Uint8Array,
    key: string,
    mimeType: string,
  ): Promise<string> {
    const safeKey = validateStorageKey(key);
    const { client, bucket } = this.getClient();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: safeKey,
        Body: buffer,
        ContentType: mimeType,
      }),
    );
    return safeKey;
  }

  async getSignedReadUrl(
    key: string,
    ttlSeconds: number = SIGNED_URL_TTL_SECONDS,
  ): Promise<string> {
    const safeKey = validateStorageKey(key);
    const { client, bucket } = this.getClient();
    const command = new GetObjectCommand({ Bucket: bucket, Key: safeKey });
    return getSignedUrl(client, command, { expiresIn: ttlSeconds });
  }

  async delete(key: string): Promise<void> {
    const safeKey = validateStorageKey(key);
    const { client, bucket } = this.getClient();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: safeKey }));
  }
}

const localProvider = new LocalStorageProvider();
const s3Provider = new S3StorageProvider();

export function getStorageProvider(): StorageProvider {
  return getEnv().STORAGE_DRIVER === 's3' ? s3Provider : localProvider;
}

export async function readLocalUploadFile(
  rawKey: string,
): Promise<{ data: Buffer; contentType: string }> {
  const filePath = resolveLocalUploadPath(rawKey);
  const data = await readFile(filePath);
  const lower = filePath.toLowerCase();
  let contentType = 'application/octet-stream';
  if (lower.endsWith('.png')) contentType = 'image/png';
  else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))
    contentType = 'image/jpeg';
  else if (lower.endsWith('.webp')) contentType = 'image/webp';
  else if (lower.endsWith('.gif')) contentType = 'image/gif';
  else if (lower.endsWith('.svg')) contentType = 'image/svg+xml';
  else if (lower.endsWith('.pdf')) contentType = 'application/pdf';
  else if (lower.endsWith('.txt')) contentType = 'text/plain; charset=utf-8';
  return { data, contentType };
}

export async function resolveMediaUrl(
  storagePath: string | null | undefined,
  externalUrl?: string | null,
): Promise<string | null> {
  if (externalUrl && externalUrl.trim().length > 0) {
    return externalUrl;
  }
  if (!storagePath || storagePath.trim().length === 0) {
    return null;
  }
  if (/^https?:\/\//i.test(storagePath)) {
    return storagePath;
  }
  return getStorageProvider().getSignedReadUrl(
    storagePath,
    SIGNED_URL_TTL_SECONDS,
  );
}
