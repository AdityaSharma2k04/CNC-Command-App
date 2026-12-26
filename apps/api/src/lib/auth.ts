import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { UserRole } from '@cnc/shared';
import { getEnv } from './env.js';
import { prisma } from './db.js';
import { HttpError } from './http.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const REFRESH_GRACE_WINDOW_MS = 10 * 1000;

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  employeeId: string | null;
  actingEmployeeId: string | null;
}

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().JWT_SECRET);
}

export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export async function hashPasswordOrPin(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPasswordOrPin(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
): Promise<string> {
  return new SignJWT({
    role: payload.role,
    employeeId: payload.employeeId,
    actingEmployeeId: payload.actingEmployeeId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getJwtKey());
}

export async function verifyAccessToken(
  token: string,
): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getJwtKey(), {
    algorithms: ['HS256'],
  });
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new HttpError(401, 'INVALID_TOKEN', 'Access token missing subject.');
  }
  const role = payload.role;
  if (role !== 'admin' && role !== 'lead' && role !== 'operator') {
    throw new HttpError(401, 'INVALID_TOKEN', 'Access token has invalid role.');
  }
  const employeeId =
    typeof payload.employeeId === 'string' ? payload.employeeId : null;
  const actingEmployeeId =
    typeof payload.actingEmployeeId === 'string'
      ? payload.actingEmployeeId
      : null;

  return {
    sub: payload.sub,
    role,
    employeeId,
    actingEmployeeId,
  };
}

export async function issueRefreshToken(
  userId: string,
  familyId?: string,
): Promise<{ rawToken: string; familyId: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashOpaqueToken(rawToken);
  const resolvedFamilyId = familyId ?? randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await prisma.refreshToken.create({
    data: {
      tokenHash,
      familyId: resolvedFamilyId,
      userId,
      expiresAt,
    },
  });

  return { rawToken, familyId: resolvedFamilyId, expiresAt };
}

export async function rotateRefreshToken(rawToken: string): Promise<{
  userId: string;
  newRawToken: string;
  familyId: string;
  expiresAt: Date;
}> {
  const tokenHash = hashOpaqueToken(rawToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
  });

  if (!existing) {
    throw new HttpError(
      401,
      'INVALID_REFRESH_TOKEN',
      'Refresh token is invalid.',
    );
  }

  const now = new Date();

  if (existing.revokedAt !== null) {
    const elapsedMs = now.getTime() - existing.revokedAt.getTime();
    if (elapsedMs <= REFRESH_GRACE_WINDOW_MS) {
      // Only grant the 10s multi-tab grace window if the family still has a live
      // successor token (i.e. this token was rotated normally, not family-wiped).
      const activeFamilyCount = await prisma.refreshToken.count({
        where: {
          familyId: existing.familyId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
      });
      if (activeFamilyCount > 0) {
        throw new HttpError(
          409,
          'REFRESH_CONFLICT',
          'Refresh token was just rotated by another tab. Adopt the updated token.',
        );
      }
      throw new HttpError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token family has been revoked.',
      );
    }

    // Reuse after grace window: wipe the entire family immediately
    await prisma.refreshToken.updateMany({
      where: {
        familyId: existing.familyId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
    throw new HttpError(
      401,
      'TOKEN_REUSE_DETECTED',
      'Revoked refresh token reuse detected. Session family revoked.',
    );
  }

  if (existing.expiresAt.getTime() <= now.getTime()) {
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: now },
    });
    throw new HttpError(
      401,
      'REFRESH_TOKEN_EXPIRED',
      'Refresh token has expired.',
    );
  }

  const newRawToken = generateOpaqueToken(32);
  const newTokenHash = hashOpaqueToken(newRawToken);
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

  await prisma.$transaction(async (tx) => {
    const updated = await tx.refreshToken.updateMany({
      where: {
        id: existing.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
    if (updated.count !== 1) {
      throw new HttpError(
        409,
        'REFRESH_CONFLICT',
        'Refresh token was concurrently rotated.',
      );
    }
    await tx.refreshToken.create({
      data: {
        tokenHash: newTokenHash,
        familyId: existing.familyId,
        userId: existing.userId,
        expiresAt,
      },
    });
  });

  return {
    userId: existing.userId,
    newRawToken,
    familyId: existing.familyId,
    expiresAt,
  };
}

export async function revokeRefreshTokenByRaw(rawToken: string): Promise<void> {
  const tokenHash = hashOpaqueToken(rawToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
  });
  if (!existing) {
    return;
  }
  await prisma.refreshToken.updateMany({
    where: {
      familyId: existing.familyId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}
