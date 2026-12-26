import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACTORY_TIMEZONE,
  getLocalDateTimeParts,
  resolveHourBucket,
  resolveShiftDateForShift,
} from '@cnc/shared';
import { app } from '../app.js';
import { prisma, pool } from '../lib/db.js';
import { validateEnv } from '../lib/env.js';
import { getStorageProvider } from '../lib/storage.js';
import { assertSafeTestDatabase, resetTestDatabase } from '../test/dbGuard.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(__dirname, '../..');

function authHeaders(
  token: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function loginAs(
  email: string,
  password = 'Password@123',
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: { id: string; role: string; employeeId: string | null };
}> {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; role: string; employeeId: string | null };
  };
}

describe('CNC Command API Integration Tests', () => {
  beforeAll(async () => {
    const testUrl = process.env.TEST_DATABASE_URL;
    assertSafeTestDatabase(testUrl);

    const envVars = {
      ...process.env,
      DATABASE_URL: testUrl,
      DIRECT_URL: testUrl,
    };

    const runPnpm = (args: string[]): void => {
      if (process.platform === 'win32') {
        execFileSync('cmd.exe', ['/d', '/s', '/c', `pnpm ${args.join(' ')}`], {
          cwd: apiRoot,
          env: envVars,
          stdio: 'pipe',
        });
      } else {
        execFileSync('pnpm', args, {
          cwd: apiRoot,
          env: envVars,
          stdio: 'pipe',
        });
      }
    };

    runPnpm(['exec', 'prisma', 'migrate', 'deploy']);

    await resetTestDatabase(testUrl);

    runPnpm(['exec', 'tsx', 'prisma/seed.ts']);

    // Ensure rate limits start clean
    const resetRes = await app.request('/api/test/reset-rate-limits', {
      method: 'POST',
    });
    expect(resetRes.status).toBe(200);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await pool.end();
  });

  it('1. Register -> OTP verify -> Login -> /me -> Refresh rotation -> 10s 409 grace -> post-10s 401 family wipe', async () => {
    const email = `integration-${Date.now()}@cnccommand.local`;
    let capturedOtp = '';
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      const text = args.map(String).join(' ');
      const match = /code=(\d{6})/.exec(text);
      if (match) capturedOtp = match[1];
    });

    const regRes = await app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Test Operator',
        email,
        password: 'StrongPassword@1',
      }),
    });
    logSpy.mockRestore();

    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as { ok: boolean; devOtpHint?: string };
    expect(regBody.ok).toBe(true);
    // devOtpHint MUST NOT be returned when NODE_ENV === 'test'
    expect(regBody.devOtpHint).toBeUndefined();
    expect(capturedOtp).toMatch(/^\d{6}$/);

    // Login before OTP verification must fail with 403
    const earlyLogin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'StrongPassword@1' }),
    });
    expect(earlyLogin.status).toBe(403);

    // Verify OTP
    const verifyRes = await app.request('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code: capturedOtp, purpose: 'register' }),
    });
    expect(verifyRes.status).toBe(200);

    // Login now succeeds
    const login = await loginAs(email, 'StrongPassword@1');
    expect(login.accessToken).toBeTruthy();
    expect(login.refreshToken).toBeTruthy();

    // GET /api/auth/me works without admin permission
    const meRes = await app.request('/api/auth/me', {
      headers: authHeaders(login.accessToken),
    });
    expect(meRes.status).toBe(200);
    const me = (await meRes.json()) as {
      user: { email: string; role: string };
      permissions: Record<string, boolean>;
    };
    expect(me.user.email).toBe(email);
    expect(me.permissions.dashboard).toBe(true);
    expect(me.permissions.system_settings).toBe(false);

    // Rotate refresh token
    const oldToken = login.refreshToken;
    const rot1 = await app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldToken }),
    });
    expect(rot1.status).toBe(200);
    const rot1Body = (await rot1.json()) as { refreshToken: string };
    const newToken = rot1Body.refreshToken;
    expect(newToken).not.toBe(oldToken);

    // Reusing oldToken within 10s returns 409 REFRESH_CONFLICT WITHOUT wiping family
    const graceRes = await app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldToken }),
    });
    expect(graceRes.status).toBe(409);
    const graceBody = (await graceRes.json()) as { error: string };
    expect(graceBody.error).toBe('REFRESH_CONFLICT');

    // newToken is STILL valid (family not wiped)
    const rot2 = await app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: newToken }),
    });
    expect(rot2.status).toBe(200);
    const rot2Body = (await rot2.json()) as { refreshToken: string };
    const latestToken = rot2Body.refreshToken;

    // Backdate oldToken.revokedAt by 15 seconds to simulate post-10s reuse
    const pastDate = new Date(Date.now() - 15_000);
    await prisma.refreshToken.updateMany({
      where: { userId: login.user.id, revokedAt: { not: null } },
      data: { revokedAt: pastDate },
    });

    const reuseRes = await app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldToken }),
    });
    expect(reuseRes.status).toBe(401);
    const reuseBody = (await reuseRes.json()) as { error: string };
    expect(reuseBody.error).toBe('TOKEN_REUSE_DETECTED');

    // Entire family is now revoked: latestToken MUST fail
    const afterWipeRes = await app.request('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: latestToken }),
    });
    expect(afterWipeRes.status).toBe(401);
  });

  it('2. RBAC enforcement across roles and live permission toggle', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const operator = await loginAs('operator@cnccommand.local');

    // Operator denied on /api/settings/permissions
    const opSettings = await app.request('/api/settings/permissions', {
      headers: authHeaders(operator.accessToken),
    });
    expect(opSettings.status).toBe(403);

    // Operator allowed on /api/attendance/roster (minimal fields only)
    const rosterRes = await app.request('/api/attendance/roster', {
      headers: authHeaders(operator.accessToken),
    });
    expect(rosterRes.status).toBe(200);
    const roster = (await rosterRes.json()) as Array<Record<string, unknown>>;
    expect(roster.length).toBeGreaterThanOrEqual(4);
    expect(roster[0]).not.toHaveProperty('hourlyRate');
    expect(roster[0]).not.toHaveProperty('pinHash');
    expect(roster[0]).not.toHaveProperty('qrToken');

    // Operator can view /api/jobs/:id with embedded tooling availability
    const j1001 = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-1001' },
    });
    const j1002 = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-1002' },
    });

    const jobDetailRes = await app.request(`/api/jobs/${j1001.id}`, {
      headers: authHeaders(operator.accessToken),
    });
    expect(jobDetailRes.status).toBe(200);
    const jobDetail = (await jobDetailRes.json()) as {
      tooling: Array<{ toolCode: string; available: boolean }>;
    };
    expect(jobDetail.tooling.length).toBeGreaterThanOrEqual(2);
    expect(jobDetail.tooling.some((t) => t.toolCode === 'T06')).toBe(true);

    // Operator denied on unowned machine job start (J-1002 on CNC-02 owned by OP-4202)
    const unownedStart = await app.request(`/api/jobs/${j1002.id}/start`, {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({}),
    });
    expect(unownedStart.status).toBe(403);

    // Operator allowed on owned machine job (J-1001 on CNC-01 owned by OP-4201)
    const ownedPause = await app.request(`/api/jobs/${j1001.id}/pause`, {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
    });
    expect(ownedPause.status).toBe(200);
    const ownedStart = await app.request(`/api/jobs/${j1001.id}/start`, {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({}),
    });
    expect(ownedStart.status).toBe(200);

    // Operator denied on /api/inventory/materials initially
    const invBefore = await app.request('/api/inventory/materials', {
      headers: authHeaders(operator.accessToken),
    });
    expect(invBefore.status).toBe(403);

    // Live toggle in DB via admin PUT /api/settings/permissions immediately grants access
    const toggleOn = await app.request('/api/settings/permissions', {
      method: 'PUT',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        permissions: [{ featureKey: 'inventory', lead: true, operator: true }],
      }),
    });
    expect(toggleOn.status).toBe(200);

    const invAfter = await app.request('/api/inventory/materials', {
      headers: authHeaders(operator.accessToken),
    });
    expect(invAfter.status).toBe(200);

    // Revert permission back to default false
    await app.request('/api/settings/permissions', {
      method: 'PUT',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        permissions: [{ featureKey: 'inventory', lead: true, operator: false }],
      }),
    });
    const invReverted = await app.request('/api/inventory/materials', {
      headers: authHeaders(operator.accessToken),
    });
    expect(invReverted.status).toBe(403);
  });

  it('3. Quick PIN switch (acting-employee) dynamically updates machine-ownership checks', async () => {
    const operator = await loginAs('operator@cnccommand.local');
    const j1002 = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-1002' },
    });

    // Initially blocked for OP-4201
    const deniedBefore = await app.request(`/api/jobs/${j1002.id}/start`, {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({}),
    });
    expect(deniedBefore.status).toBe(403);

    // Switch acting employee to OP-4202 (Priya Nair, PIN 2345, owns J-1002 / CNC-02)
    const switchRes = await app.request('/api/auth/acting-employee', {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({ employeeCode: 'OP-4202', pin: '2345' }),
    });
    expect(switchRes.status).toBe(200);
    const switchBody = (await switchRes.json()) as {
      accessToken: string;
      actingEmployee: { employeeCode: string };
    };
    expect(switchBody.actingEmployee.employeeCode).toBe('OP-4202');

    // Now OP-4202 can start and pause J-1002
    const allowedStart = await app.request(`/api/jobs/${j1002.id}/start`, {
      method: 'POST',
      headers: authHeaders(switchBody.accessToken),
      body: JSON.stringify({}),
    });
    expect(allowedStart.status).toBe(200);

    const allowedPause = await app.request(`/api/jobs/${j1002.id}/pause`, {
      method: 'POST',
      headers: authHeaders(switchBody.accessToken),
    });
    expect(allowedPause.status).toBe(200);

    // Clear acting employee -> falls back to OP-4201 -> denied on J-1002 again
    const clearRes = await app.request('/api/auth/acting-employee', {
      method: 'DELETE',
      headers: authHeaders(switchBody.accessToken),
    });
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as {
      accessToken: string;
      actingEmployee: { employeeCode: string };
    };
    expect(clearBody.actingEmployee.employeeCode).toBe('OP-4201');

    const deniedAfter = await app.request(`/api/jobs/${j1002.id}/start`, {
      method: 'POST',
      headers: authHeaders(clearBody.accessToken),
      body: JSON.stringify({}),
    });
    expect(deniedAfter.status).toBe(403);
  });

  it('4. Job start/pause/complete cascades to Machine status and blocks conflicting job (409 unless forcePauseExisting)', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const cnc03 = await prisma.machine.findUniqueOrThrow({
      where: { machineCode: 'CNC-03' },
    });
    const prt = await prisma.part.findUniqueOrThrow({
      where: { partNumber: 'PRT-1002' },
    });

    // Create two jobs on CNC-03
    const jobARes = await app.request('/api/jobs', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        jobNumber: 'J-TEST-A',
        partId: prt.id,
        quantity: 20,
        machineId: cnc03.id,
      }),
    });
    expect(jobARes.status).toBe(201);
    const jobA = (await jobARes.json()) as { id: string };

    const jobBRes = await app.request('/api/jobs', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        jobNumber: 'J-TEST-B',
        partId: prt.id,
        quantity: 30,
        machineId: cnc03.id,
      }),
    });
    expect(jobBRes.status).toBe(201);
    const jobB = (await jobBRes.json()) as { id: string };

    // Start Job A -> CNC-03 becomes running with currentJobId = jobA.id
    expect(
      (
        await app.request(`/api/jobs/${jobA.id}/start`, {
          method: 'POST',
          headers: authHeaders(admin.accessToken),
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(200);

    let m = await prisma.machine.findUniqueOrThrow({ where: { id: cnc03.id } });
    expect(m.status).toBe('running');
    expect(m.currentJobId).toBe(jobA.id);

    // Starting Job B without forcePauseExisting returns 409 Conflict
    const conflictRes = await app.request(`/api/jobs/${jobB.id}/start`, {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({}),
    });
    expect(conflictRes.status).toBe(409);

    // Starting Job B with forcePauseExisting: true pauses Job A and activates Job B
    const forcedRes = await app.request(`/api/jobs/${jobB.id}/start`, {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({ forcePauseExisting: true }),
    });
    expect(forcedRes.status).toBe(200);

    const jobAAfter = await prisma.job.findUniqueOrThrow({ where: { id: jobA.id } });
    expect(jobAAfter.status).toBe('on_hold');
    m = await prisma.machine.findUniqueOrThrow({ where: { id: cnc03.id } });
    expect(m.currentJobId).toBe(jobB.id);
    expect(m.status).toBe('running');

    // Pause -> idle
    expect(
      (
        await app.request(`/api/jobs/${jobB.id}/pause`, {
          method: 'POST',
          headers: authHeaders(admin.accessToken),
        })
      ).status,
    ).toBe(200);
    m = await prisma.machine.findUniqueOrThrow({ where: { id: cnc03.id } });
    expect(m.status).toBe('idle');

    // Complete -> idle + clears currentJobId & currentOperatorId
    expect(
      (
        await app.request(`/api/jobs/${jobB.id}/complete`, {
          method: 'POST',
          headers: authHeaders(admin.accessToken),
        })
      ).status,
    ).toBe(200);
    m = await prisma.machine.findUniqueOrThrow({ where: { id: cnc03.id } });
    expect(m.status).toBe('idle');
    expect(m.currentJobId).toBeNull();
    expect(m.currentOperatorId).toBeNull();
  });

  it('5. Timeline rejects hourBucket > 7, attaches idle STANDBY to J-IDLE, preserves mid-hour job change, handles 02:15 IST Night Shift, recalculates Job.completedQuantity', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const today = getLocalDateTimeParts(new Date(), DEFAULT_FACTORY_TIMEZONE).localDate;

    const cnc01 = await prisma.machine.findUniqueOrThrow({
      where: { machineCode: 'CNC-01' },
    });
    const cnc03 = await prisma.machine.findUniqueOrThrow({
      where: { machineCode: 'CNC-03' },
    });
    const shiftA = await prisma.shift.findUniqueOrThrow({
      where: { name: 'Shift A' },
    });
    const nightShift = await prisma.shift.findUniqueOrThrow({
      where: { name: 'Night Shift' },
    });
    const j1001 = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-1001' },
    });
    const j1003 = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-1003' },
    });
    const jIdle = await prisma.job.findUniqueOrThrow({
      where: { jobNumber: 'J-IDLE' },
    });

    // Reject hourBucket > 7 with 400
    const badBucket = await app.request('/api/timeline/save-row', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        machineId: cnc01.id,
        jobId: j1001.id,
        shiftId: shiftA.id,
        shiftDate: today,
        mode: 'PRODUCTION',
        entries: [{ hourBucket: 8, goodParts: 5 }],
      }),
    });
    expect(badBucket.status).toBe(400);

    // STANDBY on idle CNC-03 attaches to J-IDLE
    const standbyRes = await app.request('/api/timeline/save-row', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        machineId: cnc03.id,
        shiftId: shiftA.id,
        shiftDate: today,
        mode: 'STANDBY',
        entries: [{ hourBucket: 2, downtimeMinutes: 25, downtimeReason: 'No material' }],
      }),
    });
    expect(standbyRes.status).toBe(200);
    const standbyBody = (await standbyRes.json()) as {
      jobId: string;
      jobNumber: string;
      isSystemJob: boolean;
    };
    expect(standbyBody.jobId).toBe(jIdle.id);
    expect(standbyBody.jobNumber).toBe('J-IDLE');
    expect(standbyBody.isSystemJob).toBe(true);

    // Mid-hour job change in SAME (CNC-01, Shift A, today, hourBucket: 5)
    const save1 = await app.request('/api/timeline/save-row', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        machineId: cnc01.id,
        jobId: j1001.id,
        shiftId: shiftA.id,
        shiftDate: today,
        mode: 'PRODUCTION',
        entries: [{ hourBucket: 5, goodParts: 3, scrapParts: 0 }],
      }),
    });
    expect(save1.status).toBe(200);
    const save1Body = (await save1.json()) as { completedQuantity: number };
    expect(save1Body.completedQuantity).toBe(123);

    const save2 = await app.request('/api/timeline/save-row', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        machineId: cnc01.id,
        jobId: j1003.id,
        shiftId: shiftA.id,
        shiftDate: today,
        mode: 'PRODUCTION',
        entries: [{ hourBucket: 5, goodParts: 2, scrapParts: 0 }],
      }),
    });
    expect(save2.status).toBe(200);

    // Prior J-1001 log row must NOT be overwritten
    const bothRows = await prisma.productionLog.findMany({
      where: {
        machineId: cnc01.id,
        shiftId: shiftA.id,
        shiftDate: today,
        hourBucket: 5,
        logType: 'production',
      },
    });
    expect(bothRows).toHaveLength(2);

    // 02:15 IST Night Shift date & bucket resolution
    const nightTs = '2026-12-07T02:15:00+05:30';
    const resolvedNightDate = resolveShiftDateForShift(
      nightTs,
      nightShift,
      DEFAULT_FACTORY_TIMEZONE,
    );
    const resolvedNightBucket = resolveHourBucket(
      nightTs,
      nightShift,
      DEFAULT_FACTORY_TIMEZONE,
    );
    expect(resolvedNightDate).toBe('2026-12-06');
    expect(resolvedNightBucket).toBe(4);

    const nightSave = await app.request('/api/timeline/save-row', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        machineId: cnc01.id,
        jobId: j1001.id,
        shiftId: nightShift.id,
        shiftDate: resolvedNightDate,
        mode: 'PRODUCTION',
        entries: [{ hourBucket: resolvedNightBucket, goodParts: 4 }],
      }),
    });
    expect(nightSave.status).toBe(200);
    const nightBody = (await nightSave.json()) as {
      completedQuantity: number;
      logs: Array<{ startTime: string }>;
    };
    expect(nightBody.completedQuantity).toBe(127);
    // Bucket 4 of 22:00 shift on 2026-12-06 -> 2026-12-07T02:00:00+05:30 (2026-12-06T20:30:00.000Z)
    expect(nightBody.logs[0].startTime).toBe('2026-12-06T20:30:00.000Z');
  });

  it('6. Attendance PIN clock-in sets on_site, blocks double clock-in (409), clock-out sets clocked_out, and 5 wrong PINs return 429', async () => {
    const operator = await loginAs('operator@cnccommand.local');
    await app.request('/api/test/reset-rate-limits', { method: 'POST' });

    // 5 wrong PIN attempts return 401; 6th returns 429
    for (let i = 0; i < 5; i += 1) {
      const bad = await app.request('/api/attendance/clock', {
        method: 'POST',
        headers: authHeaders(operator.accessToken),
        body: JSON.stringify({
          method: 'pin',
          employeeCode: 'OP-4204',
          pin: '0000',
          action: 'in',
        }),
      });
      expect(bad.status).toBe(401);
    }
    const locked = await app.request('/api/attendance/clock', {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({
        method: 'pin',
        employeeCode: 'OP-4204',
        pin: '0000',
        action: 'in',
      }),
    });
    expect(locked.status).toBe(429);
    const lockedBody = (await locked.json()) as { retryAfterSeconds: number };
    expect(lockedBody.retryAfterSeconds).toBeGreaterThan(0);

    // Reset rate limits via test-only endpoint
    expect(
      (await app.request('/api/test/reset-rate-limits', { method: 'POST' })).status,
    ).toBe(200);

    // Valid PIN clock-in for OP-4204
    const inRes = await app.request('/api/attendance/clock', {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({
        method: 'pin',
        employeeCode: 'OP-4204',
        pin: '4567',
        action: 'in',
      }),
    });
    expect(inRes.status).toBe(201);
    const empAfterIn = await prisma.employee.findUniqueOrThrow({
      where: { employeeCode: 'OP-4204' },
    });
    expect(empAfterIn.status).toBe('on_site');

    // Double clock-in rejected with 409
    const doubleIn = await app.request('/api/attendance/clock', {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({
        method: 'pin',
        employeeCode: 'OP-4204',
        pin: '4567',
        action: 'in',
      }),
    });
    expect(doubleIn.status).toBe(409);

    // Clock-out attaches directly to open record and sets clocked_out
    const outRes = await app.request('/api/attendance/clock', {
      method: 'POST',
      headers: authHeaders(operator.accessToken),
      body: JSON.stringify({
        method: 'pin',
        employeeCode: 'OP-4204',
        pin: '4567',
        action: 'out',
      }),
    });
    expect(outRes.status).toBe(200);
    const empAfterOut = await prisma.employee.findUniqueOrThrow({
      where: { employeeCode: 'OP-4204' },
    });
    expect(empAfterOut.status).toBe('clocked_out');
  });

  it('7. Shift duration validation rejects shifts > 480 minutes with 400', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const badShift = await app.request('/api/attendance/shifts', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
      body: JSON.stringify({
        name: 'Too Long Shift',
        startTime: '06:00',
        endTime: '15:00',
      }),
    });
    expect(badShift.status).toBe(400);
    const body = (await badShift.json()) as { error: string };
    expect(body.error).toBe('INVALID_SHIFT_DURATION');
  });

  it('8. Low-stock alerts return low items from ToolTypes, Fasteners, AND Materials', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const res = await app.request('/api/inventory/alerts', {
      headers: authHeaders(admin.accessToken),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      toolTypes: Array<{ name: string }>;
      fasteners: Array<{ name: string }>;
      materials: Array<{ code: string }>;
      totalCount: number;
    };
    expect(body.toolTypes.some((t) => t.name === 'Square Shoulder Mill')).toBe(true);
    expect(body.fasteners.some((f) => f.name === 'M8 T-Slot Nut')).toBe(true);
    expect(body.fasteners.some((f) => f.name === 'Coolant Filter 10µm')).toBe(true);
    expect(body.materials.some((m) => m.code === 'MAT-TI64')).toBe(true);
    expect(body.totalCount).toBeGreaterThanOrEqual(4);
  });

  it('9. Signed upload URL returns 200 without Bearer header and 403 on tampered sig or path traversal', async () => {
    const storage = getStorageProvider();
    const key = 'tests/sample-drawing.txt';
    await storage.save(Buffer.from('CNC DRAWING DATA'), key, 'text/plain');
    const signedUrl = await storage.getSignedReadUrl(key, 3600);
    const parsed = new URL(signedUrl);

    // Valid signed URL succeeds WITHOUT Authorization header
    const okRes = await app.request(`${parsed.pathname}${parsed.search}`);
    expect(okRes.status).toBe(200);
    expect(await okRes.text()).toBe('CNC DRAWING DATA');

    // Tampered signature returns 403
    const tampered = new URL(signedUrl);
    tampered.searchParams.set('sig', '0'.repeat(64));
    const badSig = await app.request(`${tampered.pathname}${tampered.search}`);
    expect(badSig.status).toBe(403);

    // Path traversal attempt returns 403
    const traversal = await app.request(
      `/api/uploads/signed?key=${encodeURIComponent('../.env')}&exp=${Math.floor(Date.now() / 1000) + 3600}&sig=abc`,
    );
    expect(traversal.status).toBe(403);

    await storage.delete(key);
  });

  it('10. SSE ticket works once (invalidation-only payload, no PII), rejects reuse (401), and env.ts rejects missing production secrets', async () => {
    const admin = await loginAs('admin@cnccommand.local');
    const cnc03 = await prisma.machine.findUniqueOrThrow({
      where: { machineCode: 'CNC-03' },
    });

    const ticketRes = await app.request('/api/events/ticket', {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
    });
    expect(ticketRes.status).toBe(200);
    const { ticket } = (await ticketRes.json()) as { ticket: string };

    const controller = new AbortController();
    const streamRes = await app.request(`/api/events?ticket=${ticket}`, {
      signal: controller.signal,
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = streamRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial ": connected\n\n" comment
    await reader.read();

    // Trigger setup-toggle to emit invalidation-only machine.updated event
    const toggleRes = await app.request(`/api/machines/${cnc03.id}/setup-toggle`, {
      method: 'POST',
      headers: authHeaders(admin.accessToken),
    });
    expect(toggleRes.status).toBe(200);

    const chunk = await reader.read();
    const text = decoder.decode(chunk.value);
    expect(text).toContain('data: ');
    const dataLine = text
      .split('\n')
      .find((line) => line.startsWith('data: '));
    expect(dataLine).toBeDefined();
    const payload = JSON.parse(dataLine!.slice('data: '.length)) as Record<
      string,
      unknown
    >;
    expect(payload.type).toBe('machine.updated');
    expect(Object.keys(payload).sort()).toEqual(['id', 'type']);

    controller.abort();
    await reader.cancel().catch(() => {});

    // Ticket reuse MUST return 401
    const reuseRes = await app.request(`/api/events?ticket=${ticket}`);
    expect(reuseRes.status).toBe(401);

    // env.ts production secret enforcement
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cnc_command',
      }),
    ).toThrowError(/JWT_SECRET/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cnc_command',
        JWT_SECRET: 'a'.repeat(32),
        UPLOAD_SIGNING_SECRET: 'short',
      }),
    ).toThrowError(/UPLOAD_SIGNING_SECRET/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cnc_command',
        JWT_SECRET: 'a'.repeat(32),
        UPLOAD_SIGNING_SECRET: 'b'.repeat(32),
        STORAGE_DRIVER: 's3',
      }),
    ).toThrowError(/S3_BUCKET/);
  });
});
