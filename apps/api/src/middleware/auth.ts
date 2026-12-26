import type { MiddlewareHandler } from 'hono';
import type { FeatureKey, UserRole } from '@cnc/shared';
import { verifyAccessToken } from '../lib/auth.js';
import { prisma } from '../lib/db.js';
import { HttpError } from '../lib/http.js';
import { hasPermission } from '../lib/permissions.js';

export interface AuthContext {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  employeeId: string | null;
  actingEmployeeId: string | null;
}

export type AppEnv = {
  Variables: {
    auth: AuthContext;
  };
};

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Missing Bearer access token.');
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Empty Bearer access token.');
  }

  let payload;
  try {
    payload = await verifyAccessToken(token);
  } catch {
    throw new HttpError(401, 'INVALID_TOKEN', 'Access token is invalid or expired.');
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      displayName: true,
      role: true,
      status: true,
      employeeId: true,
    },
  });

  if (!user || user.status !== 'active') {
    throw new HttpError(401, 'UNAUTHORIZED', 'Account is inactive or not found.');
  }

  c.set('auth', {
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    employeeId: user.employeeId,
    actingEmployeeId: payload.actingEmployeeId,
  });

  await next();
};

export function requirePermission(
  featureKey: FeatureKey,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    const allowed = await hasPermission(auth.role, featureKey);
    if (!allowed) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        `Missing required permission: ${featureKey}`,
      );
    }
    await next();
  };
}

export function requireAnyPermission(
  featureKeys: readonly FeatureKey[],
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    for (const key of featureKeys) {
      if (await hasPermission(auth.role, key)) {
        await next();
        return;
      }
    }
    throw new HttpError(
      403,
      'FORBIDDEN',
      `Missing required permission (one of: ${featureKeys.join(', ')})`,
    );
  };
}
