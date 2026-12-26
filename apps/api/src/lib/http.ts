import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';

export class HttpError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    status: ContentfulStatusCode,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getClientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = c.req.header('x-real-ip')?.trim();
  if (realIp) return realIp;
  return '127.0.0.1';
}

export async function parseJsonBody<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const message = firstIssue?.message ?? 'Validation failed';
    const code = message.includes('INVALID_SHIFT_DURATION')
      ? 'INVALID_SHIFT_DURATION'
      : message.includes('INVALID_SHIFT_HOUR_BUCKET')
        ? 'INVALID_SHIFT_HOUR_BUCKET'
        : 'VALIDATION_ERROR';
    throw new HttpError(400, code, message, parsed.error.flatten());
  }
  return parsed.data;
}

export function parseQuery<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): z.infer<T> {
  const query = c.req.query();
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      firstIssue?.message ?? 'Invalid query parameters',
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

export function isPrismaUniqueError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2002'
  );
}

export function isPrismaNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'P2025'
  );
}
