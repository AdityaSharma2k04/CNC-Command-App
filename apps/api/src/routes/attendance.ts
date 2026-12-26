import { randomBytes } from 'node:crypto';
import { Hono } from 'hono';
import {
  AssignShiftEmployeeSchema,
  AttendanceHistoryQuerySchema,
  ClockRequestSchema,
  CreateEmployeeSchema,
  CreateShiftSchema,
  ResetEmployeePinSchema,
  UpdateEmployeeSchema,
  UpdateShiftSchema,
  resolveActiveShift,
  resolveShiftDateForShift,
  validateShiftDuration,
} from '@cnc/shared';
import { hashPasswordOrPin, verifyPasswordOrPin } from '../lib/auth.js';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  getClientIp,
  isPrismaNotFoundError,
  isPrismaUniqueError,
  parseJsonBody,
  parseQuery,
} from '../lib/http.js';
import { hasPermission } from '../lib/permissions.js';
import {
  checkRateLimit,
  clearRateLimit,
  recordRateLimitFailure,
} from '../lib/rateLimit.js';
import {
  getFactoryTimezone,
  getTodayIsoDate,
  resolveCurrentActiveShift,
} from '../lib/settings.js';
import { resolveMediaUrl } from '../lib/storage.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';
import type { Employee } from '../generated/prisma/client.js';

export const attendanceRouter = new Hono<AppEnv>();

async function sanitizeEmployee(emp: Employee) {
  const { pinHash: _pinHash, ...safe } = emp;
  const resolvedPhotoUrl = await resolveMediaUrl(emp.photoPath);
  return {
    ...safe,
    resolvedPhotoUrl,
  };
}

// Minimal roster for PIN pad / QR kiosk (no pay rates, no pinHash, no qrToken)
attendanceRouter.get(
  '/roster',
  requireAuth,
  requirePermission('operator_pin_access'),
  async (c) => {
    const employees = await prisma.employee.findMany({
      orderBy: { employeeCode: 'asc' },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        shiftId: true,
        status: true,
      },
    });
    return c.json(employees);
  },
);

attendanceRouter.get(
  '/summary',
  requireAuth,
  requirePermission('attendance'),
  async (c) => {
    const timezone = await getFactoryTimezone();
    const activeShift = await resolveCurrentActiveShift(new Date(), timezone);
    const employees = await prisma.employee.findMany({
      orderBy: { employeeCode: 'asc' },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        jobTitle: true,
        shiftId: true,
        status: true,
        clockInTime: true,
        assignedMachineId: true,
        photoPath: true,
      },
    });

    const presentOperators = await Promise.all(
      employees
        .filter((e) => e.status === 'on_site')
        .map(async (e) => ({
          ...e,
          resolvedPhotoUrl: await resolveMediaUrl(e.photoPath),
        })),
    );

    return c.json({
      date: await getTodayIsoDate(timezone),
      timezone,
      activeShift: activeShift
        ? {
            id: activeShift.shift.id,
            name: activeShift.shift.name,
            startTime: activeShift.shift.startTime,
            endTime: activeShift.shift.endTime,
            shiftDate: activeShift.shiftDate,
          }
        : null,
      counts: {
        total: employees.length,
        onSite: employees.filter((e) => e.status === 'on_site').length,
        clockedOut: employees.filter((e) => e.status === 'clocked_out').length,
        absent: employees.filter((e) => e.status === 'absent').length,
      },
      presentOperators,
    });
  },
);

attendanceRouter.get(
  '/history',
  requireAuth,
  requirePermission('attendance'),
  async (c) => {
    const query = parseQuery(c, AttendanceHistoryQuerySchema);
    const shiftDateFilter: { gte?: string; lte?: string } = {};
    if (query.from) shiftDateFilter.gte = query.from;
    if (query.to) shiftDateFilter.lte = query.to;

    const records = await prisma.attendanceRecord.findMany({
      where: {
        ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        ...(query.from || query.to ? { shiftDate: shiftDateFilter } : {}),
      },
      include: {
        employee: {
          select: { id: true, employeeCode: true, fullName: true, jobTitle: true },
        },
        shift: {
          select: { id: true, name: true, startTime: true, endTime: true },
        },
      },
      orderBy: { clockIn: 'desc' },
      take: query.limit ?? 100,
    });

    return c.json(records);
  },
);

// Clock-In / Clock-Out (PIN, QR, or Supervisor override)
attendanceRouter.post('/clock', requireAuth, async (c) => {
  const auth = c.get('auth');
  const body = await parseJsonBody(c, ClockRequestSchema);
  const ip = getClientIp(c);

  if (body.method === 'supervisor') {
    if (!(await hasPermission(auth.role, 'staff_management'))) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Missing required permission: staff_management',
      );
    }
  } else {
    if (!(await hasPermission(auth.role, 'operator_pin_access'))) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Missing required permission: operator_pin_access',
      );
    }
  }

  let employee: Employee | null = null;
  let rateIdentifier = '';

  if (body.method === 'pin') {
    rateIdentifier = body.employeeCode.toUpperCase();
    const limit = checkRateLimit('attendance-clock', ip, rateIdentifier);
    if (!limit.allowed) {
      throw new HttpError(
        429,
        'TOO_MANY_REQUESTS',
        'Too many failed PIN attempts.',
        { retryAfterSeconds: limit.retryAfterSeconds },
      );
    }

    employee = await prisma.employee.findUnique({
      where: { employeeCode: body.employeeCode },
    });
    const ok =
      employee && employee.pinHash
        ? await verifyPasswordOrPin(body.pin, employee.pinHash)
        : false;
    if (!employee || !ok) {
      recordRateLimitFailure('attendance-clock', ip, rateIdentifier);
      throw new HttpError(401, 'INVALID_PIN', 'Invalid employee code or PIN.');
    }
    clearRateLimit('attendance-clock', ip, rateIdentifier);
  } else if (body.method === 'qr') {
    rateIdentifier = `qr:${body.qrToken.slice(0, 16)}`;
    const limit = checkRateLimit('attendance-clock', ip, rateIdentifier);
    if (!limit.allowed) {
      throw new HttpError(
        429,
        'TOO_MANY_REQUESTS',
        'Too many invalid QR attempts.',
        { retryAfterSeconds: limit.retryAfterSeconds },
      );
    }

    employee = await prisma.employee.findUnique({
      where: { qrToken: body.qrToken },
    });
    if (!employee) {
      recordRateLimitFailure('attendance-clock', ip, rateIdentifier);
      throw new HttpError(401, 'INVALID_QR', 'Invalid QR badge token.');
    }
    clearRateLimit('attendance-clock', ip, rateIdentifier);
  } else {
    employee = await prisma.employee.findUnique({
      where: { id: body.employeeId },
    });
    if (!employee) {
      throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
    }
  }

  const now = new Date();
  const openRecord = await prisma.attendanceRecord.findFirst({
    where: { employeeId: employee.id, clockOut: null },
    orderBy: { clockIn: 'desc' },
  });

  const resolvedAction =
    body.action === 'toggle' ? (openRecord ? 'out' : 'in') : body.action;

  if (resolvedAction === 'out') {
    // Clock-out ALWAYS attaches to the open record directly — NEVER re-resolves shift window
    if (!openRecord) {
      throw new HttpError(
        404,
        'NO_OPEN_ATTENDANCE',
        'No active clock-in record found for this employee.',
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedRecord = await tx.attendanceRecord.update({
        where: { id: openRecord.id },
        data: {
          clockOut: now,
          ...(body.notes ? { notes: body.notes } : {}),
        },
        include: { shift: true },
      });
      const updatedEmployee = await tx.employee.update({
        where: { id: employee.id },
        data: { status: 'clocked_out' },
      });
      return { record: updatedRecord, employee: updatedEmployee };
    });

    emitSseEvent('attendance.updated', employee.id);
    return c.json({
      action: 'out',
      record: result.record,
      employee: await sanitizeEmployee(result.employee),
    });
  }

  // Clock-In
  if (openRecord) {
    throw new HttpError(
      409,
      'ALREADY_CLOCKED_IN',
      'Employee already has an active open attendance record.',
    );
  }

  const timezone = await getFactoryTimezone();
  const activeShifts = await prisma.shift.findMany({
    where: { status: 'active' },
    orderBy: { startTime: 'asc' },
  });

  let shiftId: string;
  let shiftDate: string;

  if (body.method === 'supervisor' && body.shiftId) {
    const explicitShift = await prisma.shift.findUnique({
      where: { id: body.shiftId },
    });
    if (!explicitShift) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
    }
    shiftId = explicitShift.id;
    shiftDate =
      resolveShiftDateForShift(now, explicitShift, timezone) ??
      (await getTodayIsoDate(timezone));
  } else {
    const resolution = resolveActiveShift(now, activeShifts, timezone);
    if (resolution) {
      shiftId = resolution.shift.id;
      shiftDate = resolution.shiftDate;
    } else if (employee.shiftId) {
      const assigned = activeShifts.find((s) => s.id === employee.shiftId);
      if (!assigned) {
        throw new HttpError(
          400,
          'OUTSIDE_SHIFT_WINDOW',
          'Current time is outside all active shift windows.',
        );
      }
      const computedDate = resolveShiftDateForShift(now, assigned, timezone);
      if (!computedDate) {
        throw new HttpError(
          400,
          'OUTSIDE_SHIFT_WINDOW',
          'Current time is outside your assigned shift window.',
        );
      }
      shiftId = assigned.id;
      shiftDate = computedDate;
    } else {
      throw new HttpError(
        400,
        'OUTSIDE_SHIFT_WINDOW',
        'Current time is outside all active shift windows.',
      );
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const record = await tx.attendanceRecord.create({
      data: {
        employeeId: employee.id,
        shiftId,
        shiftDate,
        clockIn: now,
        clockOut: null,
        method: body.method,
        notes: body.notes ?? null,
      },
      include: { shift: true },
    });
    const updatedEmployee = await tx.employee.update({
      where: { id: employee.id },
      data: {
        status: 'on_site',
        clockInTime: now,
      },
    });
    return { record, employee: updatedEmployee };
  });

  emitSseEvent('attendance.updated', employee.id);
  return c.json(
    {
      action: 'in',
      record: result.record,
      employee: await sanitizeEmployee(result.employee),
    },
    201,
  );
});

// ---- EMPLOYEES ----
attendanceRouter.get(
  '/employees',
  requireAuth,
  requirePermission('employee_access_directory'),
  async (c) => {
    const employees = await prisma.employee.findMany({
      orderBy: { employeeCode: 'asc' },
    });
    return c.json(await Promise.all(employees.map(sanitizeEmployee)));
  },
);

attendanceRouter.post(
  '/employees',
  requireAuth,
  requirePermission('add_new_employee'),
  async (c) => {
    const body = await parseJsonBody(c, CreateEmployeeSchema);
    const { pin, ...rest } = body;
    const pinHash = pin ? await hashPasswordOrPin(pin) : null;

    try {
      const created = await prisma.employee.create({
        data: {
          ...rest,
          pinHash,
        },
      });
      emitSseEvent('attendance.updated', created.id);
      return c.json(await sanitizeEmployee(created), 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'EMPLOYEE_CODE_EXISTS',
          'Employee code already exists.',
        );
      }
      throw err;
    }
  },
);

attendanceRouter.patch(
  '/employees/:id',
  requireAuth,
  requirePermission('staff_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateEmployeeSchema);
    const { pin, ...rest } = body;
    const pinHash = pin !== undefined ? await hashPasswordOrPin(pin) : undefined;

    try {
      const updated = await prisma.employee.update({
        where: { id },
        data: {
          ...rest,
          ...(pinHash !== undefined ? { pinHash } : {}),
        },
      });
      emitSseEvent('attendance.updated', id);
      return c.json(await sanitizeEmployee(updated));
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
      }
      throw err;
    }
  },
);

attendanceRouter.delete(
  '/employees/:id',
  requireAuth,
  requirePermission('staff_management'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.employee.delete({ where: { id } });
      emitSseEvent('attendance.updated', id);
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
      }
      throw err;
    }
  },
);

attendanceRouter.post(
  '/employees/:id/reset-pin',
  requireAuth,
  requirePermission('biometric_facial_auth'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, ResetEmployeePinSchema);
    const pinHash = await hashPasswordOrPin(body.pin);
    try {
      const updated = await prisma.employee.update({
        where: { id },
        data: { pinHash },
      });
      return c.json(await sanitizeEmployee(updated));
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
      }
      throw err;
    }
  },
);

attendanceRouter.post(
  '/employees/:id/qr-regenerate',
  requireAuth,
  requirePermission('biometric_facial_auth'),
  async (c) => {
    const id = c.req.param('id');
    const qrToken = `qr-${randomBytes(16).toString('hex')}`;
    try {
      const updated = await prisma.employee.update({
        where: { id },
        data: { qrToken },
      });
      return c.json(await sanitizeEmployee(updated));
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');
      }
      throw err;
    }
  },
);

// ---- SHIFTS ----
attendanceRouter.get('/shifts', requireAuth, async (c) => {
  const shifts = await prisma.shift.findMany({
    orderBy: { startTime: 'asc' },
    include: {
      shiftAssignments: {
        include: {
          employee: {
            select: { id: true, employeeCode: true, fullName: true, status: true },
          },
          machine: {
            select: { id: true, machineCode: true, name: true },
          },
        },
      },
    },
  });
  return c.json(shifts);
});

attendanceRouter.post(
  '/shifts',
  requireAuth,
  requirePermission('edit_shift_configuration'),
  async (c) => {
    const body = await parseJsonBody(c, CreateShiftSchema);
    const durationCheck = validateShiftDuration(body.startTime, body.endTime);
    if (!durationCheck.valid) {
      throw new HttpError(
        400,
        'INVALID_SHIFT_DURATION',
        durationCheck.error ?? 'Invalid shift duration.',
      );
    }

    try {
      const created = await prisma.shift.create({ data: body });
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(409, 'SHIFT_EXISTS', 'Shift name already exists.');
      }
      throw err;
    }
  },
);

attendanceRouter.patch(
  '/shifts/:id',
  requireAuth,
  requirePermission('edit_shift_configuration'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateShiftSchema);
    const existing = await prisma.shift.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
    }

    const startTime = body.startTime ?? existing.startTime;
    const endTime = body.endTime ?? existing.endTime;
    const durationCheck = validateShiftDuration(startTime, endTime);
    if (!durationCheck.valid) {
      throw new HttpError(
        400,
        'INVALID_SHIFT_DURATION',
        durationCheck.error ?? 'Invalid shift duration.',
      );
    }

    const updated = await prisma.shift.update({ where: { id }, data: body });
    return c.json(updated);
  },
);

attendanceRouter.delete(
  '/shifts/:id',
  requireAuth,
  requirePermission('edit_shift_configuration'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.shift.delete({ where: { id } });
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
      }
      throw err;
    }
  },
);

attendanceRouter.post(
  '/shifts/assign',
  requireAuth,
  requirePermission('edit_shift_configuration'),
  async (c) => {
    const body = await parseJsonBody(c, AssignShiftEmployeeSchema);
    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.shiftAssignment.upsert({
        where: {
          shiftId_employeeId: {
            shiftId: body.shiftId,
            employeeId: body.employeeId,
          },
        },
        update: { machineId: body.machineId ?? null },
        create: {
          shiftId: body.shiftId,
          employeeId: body.employeeId,
          machineId: body.machineId ?? null,
        },
      });
      await tx.employee.update({
        where: { id: body.employeeId },
        data: {
          shiftId: body.shiftId,
          ...(body.machineId !== undefined
            ? { assignedMachineId: body.machineId }
            : {}),
        },
      });
      return created;
    });
    emitSseEvent('attendance.updated', body.employeeId);
    return c.json(assignment);
  },
);
