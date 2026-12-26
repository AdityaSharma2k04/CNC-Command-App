import { Hono } from 'hono';
import {
  CreateMachineSchema,
  MachineFaultUpdateSchema,
  MachineSetupToggleSchema,
  UpdateMachineSchema,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  isPrismaNotFoundError,
  isPrismaUniqueError,
  parseJsonBody,
} from '../lib/http.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const machinesRouter = new Hono<AppEnv>();

machinesRouter.get(
  '/',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const machines = await prisma.machine.findMany({
      orderBy: { machineCode: 'asc' },
      include: {
        currentJob: {
          include: {
            part: {
              select: {
                id: true,
                partNumber: true,
                name: true,
                cycleTimeMinutes: true,
              },
            },
          },
        },
        currentOperator: {
          select: { id: true, employeeCode: true, fullName: true, status: true },
        },
      },
    });
    return c.json(machines);
  },
);

// Must be declared before /:id
machinesRouter.get(
  '/fleet-summary',
  requireAuth,
  requirePermission('fleet_overview'),
  async (c) => {
    const now = new Date();
    const threshold = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const machines = await prisma.machine.findMany({
      select: {
        status: true,
        errorCode: true,
        faultAcknowledged: true,
        nextMaintenanceAt: true,
      },
    });

    return c.json({
      totalMachines: machines.length,
      runningCount: machines.filter((m) => m.status === 'running').length,
      idleCount: machines.filter((m) => m.status === 'idle').length,
      setupCount: machines.filter((m) => m.status === 'setup').length,
      maintenanceCount: machines.filter((m) => m.status === 'maintenance').length,
      offlineCount: machines.filter((m) => m.status === 'offline').length,
      activeFaultCount: machines.filter(
        (m) => m.errorCode !== null && !m.faultAcknowledged,
      ).length,
      upcomingMaintenanceCount: machines.filter(
        (m) =>
          m.nextMaintenanceAt !== null &&
          m.nextMaintenanceAt.getTime() <= threshold.getTime(),
      ).length,
    });
  },
);

machinesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const machine = await prisma.machine.findUnique({
      where: { id },
      include: {
        currentJob: { include: { part: true } },
        currentOperator: {
          select: { id: true, employeeCode: true, fullName: true, status: true },
        },
      },
    });
    if (!machine) {
      throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
    }
    return c.json(machine);
  },
);

machinesRouter.post(
  '/',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const body = await parseJsonBody(c, CreateMachineSchema);
    try {
      const created = await prisma.machine.create({
        data: {
          ...body,
          nextMaintenanceAt: body.nextMaintenanceAt
            ? new Date(body.nextMaintenanceAt)
            : null,
        },
      });
      emitSseEvent('machine.updated', created.id);
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'MACHINE_CODE_EXISTS',
          `Machine code "${body.machineCode}" already exists.`,
        );
      }
      throw err;
    }
  },
);

machinesRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateMachineSchema);

    let alertTouched = false;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.machine.findUnique({ where: { id } });
      if (!existing) {
        throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
      }

      const machine = await tx.machine.update({
        where: { id },
        data: {
          ...body,
          ...(body.nextMaintenanceAt !== undefined
            ? {
                nextMaintenanceAt: body.nextMaintenanceAt
                  ? new Date(body.nextMaintenanceAt)
                  : null,
              }
            : {}),
        },
      });

      if (body.errorCode) {
        const refId = `fault:${machine.id}:${body.errorCode}`;
        await tx.alertMessage.upsert({
          where: { refId },
          update: {
            title: `${machine.machineCode} Fault: ${body.errorCode}`,
            body:
              body.errorMessage ??
              machine.errorMessage ??
              `Critical fault ${body.errorCode} reported on ${machine.name}.`,
            priority: 'critical',
            machineId: machine.id,
            acknowledged: body.faultAcknowledged ?? false,
            dismissed: false,
          },
          create: {
            refId,
            title: `${machine.machineCode} Fault: ${body.errorCode}`,
            body:
              body.errorMessage ??
              machine.errorMessage ??
              `Critical fault ${body.errorCode} reported on ${machine.name}.`,
            priority: 'critical',
            machineId: machine.id,
            isRead: false,
            acknowledged: false,
            dismissed: false,
          },
        });
        alertTouched = true;
      } else if (body.errorCode === null && existing.errorCode) {
        await tx.alertMessage.updateMany({
          where: {
            machineId: machine.id,
            refId: `fault:${machine.id}:${existing.errorCode}`,
          },
          data: { acknowledged: true, isRead: true },
        });
        alertTouched = true;
      }

      return machine;
    });

    emitSseEvent('machine.updated', updated.id);
    if (alertTouched) {
      emitSseEvent('alert.updated');
    }
    return c.json(updated);
  },
);

machinesRouter.post(
  '/:id/fault',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, MachineFaultUpdateSchema);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.machine.findUnique({ where: { id } });
      if (!existing) {
        throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
      }

      if (body.errorCode === null) {
        const machine = await tx.machine.update({
          where: { id },
          data: {
            errorCode: null,
            errorMessage: null,
            faultAcknowledged: false,
          },
        });
        if (existing.errorCode) {
          await tx.alertMessage.updateMany({
            where: {
              machineId: id,
              refId: `fault:${id}:${existing.errorCode}`,
            },
            data: { acknowledged: true, isRead: true },
          });
        }
        return machine;
      }

      const machine = await tx.machine.update({
        where: { id },
        data: {
          errorCode: body.errorCode,
          errorMessage: body.errorMessage ?? null,
          faultAcknowledged: body.faultAcknowledged ?? false,
        },
      });
      const refId = `fault:${id}:${body.errorCode}`;
      await tx.alertMessage.upsert({
        where: { refId },
        update: {
          title: `${machine.machineCode} Fault: ${body.errorCode}`,
          body:
            body.errorMessage ??
            `Critical fault ${body.errorCode} reported on ${machine.name}.`,
          priority: 'critical',
          machineId: id,
          acknowledged: body.faultAcknowledged ?? false,
          dismissed: false,
        },
        create: {
          refId,
          title: `${machine.machineCode} Fault: ${body.errorCode}`,
          body:
            body.errorMessage ??
            `Critical fault ${body.errorCode} reported on ${machine.name}.`,
          priority: 'critical',
          machineId: id,
          isRead: false,
          acknowledged: body.faultAcknowledged ?? false,
          dismissed: false,
        },
      });
      return machine;
    });

    emitSseEvent('machine.updated', updated.id);
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

machinesRouter.post(
  '/:id/fault/acknowledge',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const id = c.req.param('id');
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.machine.findUnique({ where: { id } });
      if (!existing) {
        throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
      }
      const machine = await tx.machine.update({
        where: { id },
        data: { faultAcknowledged: true },
      });
      if (existing.errorCode) {
        await tx.alertMessage.updateMany({
          where: { refId: `fault:${id}:${existing.errorCode}` },
          data: { acknowledged: true, isRead: true },
        });
      }
      return machine;
    });
    emitSseEvent('machine.updated', updated.id);
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

machinesRouter.post(
  '/:id/setup-toggle',
  requireAuth,
  requirePermission('kinetic_production_timeline'),
  async (c) => {
    const id = c.req.param('id');
    const rawBody = await c.req.text();
    let requestedSetup: boolean | undefined;
    if (rawBody.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(rawBody);
      } catch {
        throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
      }
      const parsed = MachineSetupToggleSchema.safeParse(json);
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid setup-toggle payload.');
      }
      requestedSetup = parsed.data.setup;
    }

    const existing = await prisma.machine.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
    }

    const nextStatus =
      requestedSetup !== undefined
        ? requestedSetup
          ? 'setup'
          : 'idle'
        : existing.status === 'setup'
          ? 'idle'
          : 'setup';

    const updated = await prisma.machine.update({
      where: { id },
      data: { status: nextStatus },
    });
    emitSseEvent('machine.updated', updated.id);
    return c.json(updated);
  },
);

machinesRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.machine.delete({ where: { id } });
      emitSseEvent('machine.updated', id);
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
      }
      throw err;
    }
  },
);
