import type { AuthTokensResponse } from '@cnc/shared';
import {
  STORAGE_KEYS,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  readLatestTokens,
  resolveApiBaseUrl,
  saveTokens,
} from './storage';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfterSeconds?: number;
  public readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { retryAfterSeconds?: number; details?: unknown },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.details = options?.details;
  }
}

type AuthBroadcastMessage =
  | { type: 'tokens'; accessToken: string; refreshToken: string }
  | { type: 'logout' };

let channel: BroadcastChannel | null = null;
const logoutListeners = new Set<() => void>();
let refreshPromise: Promise<boolean> | null = null;

function getAuthChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel('cnc-auth');
    channel.addEventListener('message', (event: MessageEvent<AuthBroadcastMessage>) => {
      const msg = event.data;
      if (msg?.type === 'tokens') {
        void saveTokens(msg.accessToken, msg.refreshToken);
      } else if (msg?.type === 'logout') {
        void clearTokens();
        for (const cb of logoutListeners) cb();
      }
    });
  }
  return channel;
}

// Initialize cross-tab listener immediately in browser environments
if (typeof window !== 'undefined') {
  getAuthChannel();
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEYS.ACCESS_TOKEN_KEY && event.newValue === null) {
      void clearTokens();
      for (const cb of logoutListeners) cb();
    }
  });
}

export function onForcedLogout(cb: () => void): () => void {
  logoutListeners.add(cb);
  return () => {
    logoutListeners.delete(cb);
  };
}

export function broadcastTokens(accessToken: string, refreshToken: string): void {
  getAuthChannel()?.postMessage({
    type: 'tokens',
    accessToken,
    refreshToken,
  } satisfies AuthBroadcastMessage);
}

export function broadcastLogout(): void {
  getAuthChannel()?.postMessage({ type: 'logout' } satisfies AuthBroadcastMessage);
}

const SKIP_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/verify-otp',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/acting-employee',
  '/api/attendance/clock',
]);

async function waitForSiblingToken(previousAccessToken: string | null): Promise<boolean> {
  // Poll storage briefly so a sibling tab that just completed refresh can write its tokens
  for (let i = 0; i < 6; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    const latest = await readLatestTokens();
    if (
      latest.accessToken &&
      latest.accessToken !== previousAccessToken &&
      latest.refreshToken
    ) {
      return true;
    }
  }
  return false;
}

async function performRefresh(): Promise<boolean> {
  const previousAccessToken = getAccessToken();
  const currentRefreshToken =
    getRefreshToken() ?? (await readLatestTokens()).refreshToken;

  if (!currentRefreshToken) {
    return false;
  }

  const baseUrl = resolveApiBaseUrl();
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: currentRefreshToken }),
    });
  } catch {
    return false;
  }

  if (res.ok) {
    const data = (await res.json()) as AuthTokensResponse;
    await saveTokens(data.accessToken, data.refreshToken);
    broadcastTokens(data.accessToken, data.refreshToken);
    return true;
  }

  if (res.status === 409) {
    // Another tab just rotated the token within the 10s grace window — adopt it without logging out
    const adopted = await waitForSiblingToken(previousAccessToken);
    if (adopted) {
      return true;
    }
    // Even if storage already matched, confirm we still have a token instead of logging out
    const latest = await readLatestTokens();
    return Boolean(latest.accessToken);
  }

  // Genuine 401/revocation: force logout
  await clearTokens();
  broadcastLogout();
  for (const cb of logoutListeners) cb();
  return false;
}

/**
 * Single-flight refresh mutex so concurrent 401s share one refresh call.
 */
export function refreshSessionSingleFlight(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  let code = `HTTP_${res.status}`;
  let message = res.statusText || 'Request failed';
  let retryAfterSeconds: number | undefined;
  let details: unknown;

  try {
    const json = (await res.json()) as Record<string, unknown>;
    if (typeof json.error === 'string') code = json.error;
    if (typeof json.message === 'string') message = json.message;
    if (typeof json.retryAfterSeconds === 'number') {
      retryAfterSeconds = json.retryAfterSeconds;
    }
    if ('details' in json) details = json.details;
  } catch {
    // Fallback to HTTP status text
  }

  return new ApiError(res.status, code, message, {
    retryAfterSeconds,
    details,
  });
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const baseUrl = resolveApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const isFormData = options.body instanceof FormData;

  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(options.headers);
    if (!isFormData && options.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!options.skipAuth && token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  };

  const bodyPayload: BodyInit | undefined =
    options.body === undefined
      ? undefined
      : isFormData
        ? (options.body as FormData)
        : JSON.stringify(options.body);

  let token = getAccessToken();
  let res = await fetch(`${baseUrl}${normalizedPath}`, {
    ...options,
    headers: buildHeaders(token),
    body: bodyPayload,
  });

  if (
    res.status === 401 &&
    !options.skipAuth &&
    !SKIP_REFRESH_PATHS.has(normalizedPath.split('?')[0] ?? '')
  ) {
    const refreshed = await refreshSessionSingleFlight();
    if (refreshed) {
      token = getAccessToken();
      res = await fetch(`${baseUrl}${normalizedPath}`, {
        ...options,
        headers: buildHeaders(token),
        body: bodyPayload,
      });
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export const apiClient = {
  get: <T>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
