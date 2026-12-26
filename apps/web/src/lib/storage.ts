import { Preferences } from '@capacitor/preferences';
import { isNativeCapacitor } from './platform';

const ACCESS_TOKEN_KEY = 'cnc_access_token';
const REFRESH_TOKEN_KEY = 'cnc_refresh_token';
const SERVER_URL_KEY = 'cnc_server_url';

let cachedAccessToken: string | null = null;
let cachedRefreshToken: string | null = null;
let cachedServerUrl: string | null = null;
let hydrated = false;

async function readRaw(key: string): Promise<string | null> {
  if (isNativeCapacitor()) {
    const { value } = await Preferences.get({ key });
    return value ?? null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeRaw(key: string, value: string | null): Promise<void> {
  if (isNativeCapacitor()) {
    if (value === null) {
      await Preferences.remove({ key });
    } else {
      await Preferences.set({ key, value });
    }
    return;
  }
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function hydrateStorage(): Promise<void> {
  const [access, refresh, serverUrl] = await Promise.all([
    readRaw(ACCESS_TOKEN_KEY),
    readRaw(REFRESH_TOKEN_KEY),
    readRaw(SERVER_URL_KEY),
  ]);
  cachedAccessToken = access;
  cachedRefreshToken = refresh;
  cachedServerUrl = serverUrl ? normalizeUrl(serverUrl) : null;
  hydrated = true;
}

export function getAccessToken(): string | null {
  if (!hydrated && !isNativeCapacitor()) {
    try {
      cachedAccessToken = window.localStorage.getItem(ACCESS_TOKEN_KEY);
    } catch {
      cachedAccessToken = null;
    }
  }
  return cachedAccessToken;
}

export function getRefreshToken(): string | null {
  if (!hydrated && !isNativeCapacitor()) {
    try {
      cachedRefreshToken = window.localStorage.getItem(REFRESH_TOKEN_KEY);
    } catch {
      cachedRefreshToken = null;
    }
  }
  return cachedRefreshToken;
}

export async function readLatestTokens(): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
}> {
  const [accessToken, refreshToken] = await Promise.all([
    readRaw(ACCESS_TOKEN_KEY),
    readRaw(REFRESH_TOKEN_KEY),
  ]);
  cachedAccessToken = accessToken;
  cachedRefreshToken = refreshToken;
  return { accessToken, refreshToken };
}

export async function saveTokens(
  accessToken: string,
  refreshToken: string,
): Promise<void> {
  cachedAccessToken = accessToken;
  cachedRefreshToken = refreshToken;
  await Promise.all([
    writeRaw(ACCESS_TOKEN_KEY, accessToken),
    writeRaw(REFRESH_TOKEN_KEY, refreshToken),
  ]);
}

export async function saveAccessToken(accessToken: string): Promise<void> {
  cachedAccessToken = accessToken;
  await writeRaw(ACCESS_TOKEN_KEY, accessToken);
}

export async function clearTokens(): Promise<void> {
  cachedAccessToken = null;
  cachedRefreshToken = null;
  await Promise.all([
    writeRaw(ACCESS_TOKEN_KEY, null),
    writeRaw(REFRESH_TOKEN_KEY, null),
  ]);
}

export function getSavedServerUrl(): string | null {
  if (!hydrated && !isNativeCapacitor()) {
    try {
      const raw = window.localStorage.getItem(SERVER_URL_KEY);
      cachedServerUrl = raw ? normalizeUrl(raw) : null;
    } catch {
      cachedServerUrl = null;
    }
  }
  return cachedServerUrl;
}

export async function saveServerUrl(url: string | null): Promise<void> {
  const normalized = url && url.trim().length > 0 ? normalizeUrl(url) : null;
  cachedServerUrl = normalized;
  await writeRaw(SERVER_URL_KEY, normalized);
}

/**
 * Resolves API base URL: saved serverUrl preference -> VITE_API_URL -> http://localhost:4000
 */
export function resolveApiBaseUrl(): string {
  const saved = getSavedServerUrl();
  if (saved) return saved;
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) return normalizeUrl(envUrl);
  return 'http://localhost:4000';
}

export const STORAGE_KEYS = {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  SERVER_URL_KEY,
} as const;
