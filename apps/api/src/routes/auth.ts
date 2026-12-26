import { randomInt } from 'node:crypto';
import { Hono } from 'hono';
import {
  ActingEmployeeSwitchSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshTokenRequestSchema,
  RegisterRequestSchema,
  ResetPasswordRequestSchema,
  VerifyOtpRequestSchema,
  type ActingEmployeeSummary,
  type AuthUserDto,
} from '@cnc/shared';
import {
  hashOpaqueToken,
  hashPasswordOrPin,
  issueRefreshToken,
  revokeRefreshTokenByRaw,
  rotateRefreshToken,
  signAccessToken,
  verifyPasswordOrPin,
} from '../lib/auth.js';
import { prisma } from '../lib/db.js';
import { sendOtpEmail } from '../lib/email.js';
import {
  HttpError,
  getClientIp,
  isPrismaUniqueError,
  parseJsonBody,
} from '../lib/http.js';
import { getPermissionsForRole } from '../lib/permissions.js';
import {
  checkRateLimit,
  clearRateLimit,
  recordRateLimitFailure,
} from '../lib/rateLimit.js';
import { requireAuth, requirePermission, type AppEnv } from '../middleware/auth.js';
import type { Employee, User } from '../generated/prisma/client.js';

export const authRouter = new Hono<AppEnv>();

const OTP_TTL_MS = 15 * 60 * 1000;

function toUserDto(user: User): AuthUserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    employeeId: user.employeeId,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function toEmployeeSummary(
  employee: Employee | null,
): ActingEmployeeSummary | null {
  if (!employee) return null;
  return {
    id: employee.id,
    employeeCode: employee.employeeCode,
    fullName: employee.fullName,
    jobTitle: employee.jobTitle,
    shiftId: employee.shiftId,
    status: employee.status,
    assignedMachineId: employee.assignedMachineId,
  };
}

function enforceRateLimit(bucket: string, ip: string, identifier: string): void {
  const status = checkRateLimit(bucket, ip, identifier);
  if (!status.allowed) {
    throw new HttpError(
      429,
      'TOO_MANY_REQUESTS',
      'Too many failed attempts. Please try again later.',
      { retryAfterSeconds: status.retryAfterSeconds },
    );
  }
}

authRouter.post('/register', async (c) => {
  const body = await parseJsonBody(c, RegisterRequestSchema);
  const email = body.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  if (body.shiftId) {
    const shift = await prisma.shift.findUnique({ where: { id: body.shiftId } });
    if (!shift) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Selected shift not found.');
    }
  }

  const passwordHash = await hashPasswordOrPin(body.password);
  const pinHash = body.pin ? await hashPasswordOrPin(body.pin) : null;
  const otpCode = String(randomInt(100000, 1000000));
  const codeHash = hashOpaqueToken(otpCode);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  try {
    await prisma.$transaction(async (tx) => {
      let employeeId: string | null = null;
      if (body.shiftId || body.certification || pinHash) {
        const suffix = randomInt(1000, 9999);
        const empCode = `OP-${Date.now().toString().slice(-4)}${suffix}`;
        const employee = await tx.employee.create({
          data: {
            employeeCode: empCode,
            fullName: body.displayName,
            jobTitle: 'CNC Operator',
            shiftId: body.shiftId ?? null,
            certification: body.certification ?? null,
            pinHash,
            status: 'absent',
          },
        });
        employeeId = employee.id;
      }

      await tx.user.create({
        data: {
          email,
          passwordHash,
          displayName: body.displayName,
          role: 'operator',
          status: 'active',
          emailVerified: false,
          employeeId,
        },
      });

      await tx.emailOtp.create({
        data: {
          email,
          codeHash,
          purpose: 'register',
          expiresAt,
        },
      });
    });
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    throw err;
  }

  const sent = await sendOtpEmail(email, otpCode, 'register');
  return c.json(
    {
      ok: true,
      email,
      ...(sent.devOtpHint ? { devOtpHint: sent.devOtpHint } : {}),
    },
    201,
  );
});

authRouter.post('/verify-otp', async (c) => {
  const body = await parseJsonBody(c, VerifyOtpRequestSchema);
  const email = body.email.toLowerCase();
  const ip = getClientIp(c);

  enforceRateLimit('verify-otp', ip, email);

  const now = new Date();
  const codeHash = hashOpaqueToken(body.code);
  const otp = await prisma.emailOtp.findFirst({
    where: {
      email,
      purpose: body.purpose,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp || otp.codeHash !== codeHash) {
    const updated = recordRateLimitFailure('verify-otp', ip, email);
    if (!updated.allowed) {
      throw new HttpError(
        429,
        'TOO_MANY_REQUESTS',
        'Too many invalid OTP attempts.',
        { retryAfterSeconds: updated.retryAfterSeconds },
      );
    }
    throw new HttpError(400, 'INVALID_OTP', 'Invalid or expired OTP code.');
  }

  clearRateLimit('verify-otp', ip, email);

  await prisma.$transaction(async (tx) => {
    await tx.emailOtp.update({
      where: { id: otp.id },
      data: { consumedAt: now },
    });
    if (body.purpose === 'register') {
      await tx.user.updateMany({
        where: { email },
        data: { emailVerified: true },
      });
    }
  });

  return c.json({ ok: true, verified: true });
});

authRouter.post('/login', async (c) => {
  const body = await parseJsonBody(c, LoginRequestSchema);
  const email = body.email.toLowerCase();
  const ip = getClientIp(c);

  enforceRateLimit('login', ip, email);

  const user = await prisma.user.findUnique({
    where: { email },
    include: { employee: true },
  });

  const passwordOk = user
    ? await verifyPasswordOrPin(body.password, user.passwordHash)
    : false;

  if (!user || user.status !== 'active' || !passwordOk) {
    recordRateLimitFailure('login', ip, email);
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (!user.emailVerified) {
    throw new HttpError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email via OTP before signing in.',
    );
  }

  clearRateLimit('login', ip, email);

  const accessToken = await signAccessToken({
    sub: user.id,
    role: user.role,
    employeeId: user.employeeId,
    actingEmployeeId: null,
  });
  const refresh = await issueRefreshToken(user.id);

  return c.json({
    accessToken,
    refreshToken: refresh.rawToken,
    user: toUserDto(user),
    actingEmployee: toEmployeeSummary(user.employee),
  });
});

authRouter.post('/refresh', async (c) => {
  const body = await parseJsonBody(c, RefreshTokenRequestSchema);
  const rotated = await rotateRefreshToken(body.refreshToken);

  const user = await prisma.user.findUnique({
    where: { id: rotated.userId },
    include: { employee: true },
  });
  if (!user || user.status !== 'active') {
    throw new HttpError(401, 'UNAUTHORIZED', 'User account is inactive.');
  }

  const accessToken = await signAccessToken({
    sub: user.id,
    role: user.role,
    employeeId: user.employeeId,
    actingEmployeeId: null,
  });

  return c.json({
    accessToken,
    refreshToken: rotated.newRawToken,
    user: toUserDto(user),
    actingEmployee: toEmployeeSummary(user.employee),
  });
});

authRouter.post('/logout', async (c) => {
  const body = await parseJsonBody(c, LogoutRequestSchema);
  if (body.refreshToken) {
    await revokeRefreshTokenByRaw(body.refreshToken);
  }
  return c.json({ ok: true });
});

authRouter.post('/forgot-password', async (c) => {
  const body = await parseJsonBody(c, ForgotPasswordRequestSchema);
  const email = body.email.toLowerCase();
  const ip = getClientIp(c);

  enforceRateLimit('forgot-password', ip, email);
  recordRateLimitFailure('forgot-password', ip, email);

  const user = await prisma.user.findUnique({ where: { email } });
  let devOtpHint: string | undefined;

  if (user && user.status === 'active') {
    const otpCode = String(randomInt(100000, 1000000));
    await prisma.emailOtp.create({
      data: {
        email,
        codeHash: hashOpaqueToken(otpCode),
        purpose: 'reset_password',
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
      },
    });
    const sent = await sendOtpEmail(email, otpCode, 'reset_password');
    devOtpHint = sent.devOtpHint;
  }

  return c.json({
    ok: true,
    ...(devOtpHint ? { devOtpHint } : {}),
  });
});

authRouter.post('/reset-password', async (c) => {
  const body = await parseJsonBody(c, ResetPasswordRequestSchema);
  const email = body.email.toLowerCase();
  const now = new Date();
  const codeHash = hashOpaqueToken(body.code);

  const otp = await prisma.emailOtp.findFirst({
    where: {
      email,
      purpose: 'reset_password',
      consumedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp || otp.codeHash !== codeHash) {
    throw new HttpError(400, 'INVALID_OTP', 'Invalid or expired reset OTP.');
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new HttpError(404, 'USER_NOT_FOUND', 'Account not found.');
  }

  const passwordHash = await hashPasswordOrPin(body.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.emailOtp.update({
      where: { id: otp.id },
      data: { consumedAt: now },
    });
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });
  });

  return c.json({ ok: true });
});

// Caller Permission Endpoint (no admin permission required — Spec Section 10 item 9)
authRouter.get('/me', requireAuth, async (c) => {
  const auth = c.get('auth');
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
  });
  if (!user) {
    throw new HttpError(401, 'UNAUTHORIZED', 'User not found.');
  }

  const effectiveEmployeeId = auth.actingEmployeeId ?? user.employeeId;
  const actingEmployee = effectiveEmployeeId
    ? await prisma.employee.findUnique({ where: { id: effectiveEmployeeId } })
    : null;
  const permissions = await getPermissionsForRole(user.role);

  return c.json({
    user: toUserDto(user),
    actingEmployee: toEmployeeSummary(actingEmployee),
    permissions,
  });
});

// Quick PIN Switch ("Acting Employee" for shared kiosk — Spec Section 10 item 10)
authRouter.post(
  '/acting-employee',
  requireAuth,
  requirePermission('operator_pin_access'),
  async (c) => {
    const auth = c.get('auth');
    const body = await parseJsonBody(c, ActingEmployeeSwitchSchema);
    const ip = getClientIp(c);
    const identifier = body.employeeCode.toUpperCase();

    enforceRateLimit('acting-employee', ip, identifier);

    const employee = await prisma.employee.findUnique({
      where: { employeeCode: body.employeeCode },
    });

    const pinValid =
      employee && employee.pinHash
        ? await verifyPasswordOrPin(body.pin, employee.pinHash)
        : false;

    if (!employee || !pinValid) {
      recordRateLimitFailure('acting-employee', ip, identifier);
      throw new HttpError(401, 'INVALID_PIN', 'Invalid employee code or PIN.');
    }

    clearRateLimit('acting-employee', ip, identifier);

    const accessToken = await signAccessToken({
      sub: auth.userId,
      role: auth.role,
      employeeId: auth.employeeId,
      actingEmployeeId: employee.id,
    });

    return c.json({
      accessToken,
      actingEmployee: toEmployeeSummary(employee),
    });
  },
);

authRouter.delete('/acting-employee', requireAuth, async (c) => {
  const auth = c.get('auth');
  const employee = auth.employeeId
    ? await prisma.employee.findUnique({ where: { id: auth.employeeId } })
    : null;

  const accessToken = await signAccessToken({
    sub: auth.userId,
    role: auth.role,
    employeeId: auth.employeeId,
    actingEmployeeId: null,
  });

  return c.json({
    accessToken,
    actingEmployee: toEmployeeSummary(employee),
  });
});
