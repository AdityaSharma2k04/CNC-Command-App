import {
  DEFAULT_PERMISSION_MATRIX,
  getDefaultPermissionsForRole,
  type FeatureKey,
  type PermissionMap,
  type UserRole,
} from '@cnc/shared';
import { prisma } from './db.js';

interface CachedRow {
  admin: boolean;
  lead: boolean;
  operator: boolean;
}

let permissionCache: Map<string, CachedRow> | null = null;

async function loadCache(): Promise<Map<string, CachedRow>> {
  if (permissionCache !== null) {
    return permissionCache;
  }
  const rows = await prisma.accessPermission.findMany();
  const map = new Map<string, CachedRow>();
  for (const row of rows) {
    map.set(row.featureKey, {
      admin: true,
      lead: row.lead,
      operator: row.operator,
    });
  }
  // Seed defaults for any key missing in DB so permissions remain predictable
  for (const entry of DEFAULT_PERMISSION_MATRIX) {
    if (!map.has(entry.featureKey)) {
      map.set(entry.featureKey, {
        admin: true,
        lead: entry.lead,
        operator: entry.operator,
      });
    }
  }
  permissionCache = map;
  return map;
}

export function invalidatePermissionsCache(): void {
  permissionCache = null;
}

export async function hasPermission(
  role: UserRole,
  featureKey: FeatureKey,
): Promise<boolean> {
  if (role === 'admin') {
    return true;
  }
  const cache = await loadCache();
  const entry = cache.get(featureKey);
  if (!entry) {
    return getDefaultPermissionsForRole(role)[featureKey];
  }
  return entry[role];
}

export async function getPermissionsForRole(
  role: UserRole,
): Promise<PermissionMap> {
  if (role === 'admin') {
    return getDefaultPermissionsForRole('admin');
  }
  const cache = await loadCache();
  const map = getDefaultPermissionsForRole(role);
  for (const entry of DEFAULT_PERMISSION_MATRIX) {
    const cached = cache.get(entry.featureKey);
    if (cached) {
      map[entry.featureKey] = cached[role];
    }
  }
  return map;
}
