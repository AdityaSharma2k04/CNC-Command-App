export const RATE_LIMIT_MAX_ATTEMPTS = 5;
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const failureLog = new Map<string, number[]>();

function makeKey(bucket: string, ip: string, identifier: string): string {
  return `${bucket}:${ip.trim()}:${identifier.trim().toLowerCase()}`;
}

function pruneTimestamps(timestamps: number[], now: number): number[] {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  return timestamps.filter((ts) => ts > cutoff);
}

export function checkRateLimit(
  bucket: string,
  ip: string,
  identifier: string,
  now = Date.now(),
): RateLimitStatus {
  const key = makeKey(bucket, ip, identifier);
  const current = pruneTimestamps(failureLog.get(key) ?? [], now);
  if (current.length === 0) {
    failureLog.delete(key);
    return {
      allowed: true,
      remaining: RATE_LIMIT_MAX_ATTEMPTS,
      retryAfterSeconds: 0,
    };
  }
  failureLog.set(key, current);

  if (current.length >= RATE_LIMIT_MAX_ATTEMPTS) {
    const oldest = current[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000),
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  return {
    allowed: true,
    remaining: RATE_LIMIT_MAX_ATTEMPTS - current.length,
    retryAfterSeconds: 0,
  };
}

export function recordRateLimitFailure(
  bucket: string,
  ip: string,
  identifier: string,
  now = Date.now(),
): RateLimitStatus {
  const key = makeKey(bucket, ip, identifier);
  const current = pruneTimestamps(failureLog.get(key) ?? [], now);
  current.push(now);
  failureLog.set(key, current);
  return checkRateLimit(bucket, ip, identifier, now);
}

export function clearRateLimit(
  bucket: string,
  ip: string,
  identifier: string,
): void {
  const key = makeKey(bucket, ip, identifier);
  failureLog.delete(key);
}

export function resetAllRateLimits(): void {
  failureLog.clear();
}
