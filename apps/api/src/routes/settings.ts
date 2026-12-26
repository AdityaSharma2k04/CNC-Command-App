import { Hono } from 'hono';
import {
  AdminCreateUserSchema,
  AdminUpdateUserRoleSchema,
  DEFAULT_PERMISSION_MATRIX,
  UpdateFactorySettingsSchema,
  UpdatePermissionsMatrixSchema,
} from '@cnc/shared';
import { hashPasswordOrPin } from '../lib/auth.js';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  isPrismaUniqueError,
  parseJsonBody,
} from '../lib/http.js';
import { invalidatePermissionsCache } from '../lib/permissions.js';
import { getFactorySettings } from '../lib/settings.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const settingsRouter = new Hono<AppEnv>();

// 32-row RBAC Permissions Matrix
settingsRouter.get(
  '/permissions',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const rows = await prisma.accessPermission.findMany();
    const orderMap = new Map(
      DEFAULT_PERMISSION_MATRIX.map((entry) => [entry.featureKey as string, entry.order]),
    );
    const sorted = rows
      .slice()
      .sort(
        (a, b) =>
          (orderMap.get(a.featureKey) ?? 999) -
          (orderMap.get(b.featureKey) ?? 999),
      );
    return c.json(sorted);
  },
);

settingsRouter.put(
  '/permissions',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const body = await parseJsonBody(c, UpdatePermissionsMatrixSchema);
    const labelMap = new Map(
      DEFAULT_PERMISSION_MATRIX.map((entry) => [entry.featureKey as string, entry.label]),
    );

    await prisma.$transaction(async (tx) => {
      for (const row of body.permissions) {
        await tx.accessPermission.upsert({
          where: { featureKey: row.featureKey },
          update: {
            // Admin is ALWAYS locked true (Spec Section 6)
            admin: true,
            lead: row.lead,
            operator: row.operator,
          },
          create: {
            featureKey: row.featureKey,
            label: labelMap.get(row.featureKey) ?? row.featureKey,
            admin: true,
            lead: row.lead,
            operator: row.operator,
          },
        });
      }
    });

    invalidatePermissionsCache();
    emitSseEvent('permissions.updated');

    const rows = await prisma.accessPermission.findMany();
    const orderMap = new Map(
      DEFAULT_PERMISSION_MATRIX.map((entry) => [entry.featureKey as string, entry.order]),
    );
    return c.json(
      rows
        .slice()
        .sort(
          (a, b) =>
            (orderMap.get(a.featureKey) ?? 999) -
            (orderMap.get(b.featureKey) ?? 999),
        ),
    );
  },
);

// Users management
settingsRouter.get(
  '/users',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        status: true,
        emailVerified: true,
        employeeId: true,
        createdAt: true,
        updatedAt: true,
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            shiftId: true,
            assignedMachineId: true,
          },
        },
      },
    });
    return c.json(users);
  },
);

// Admin Direct User Provisioning (emailVerified: true)
settingsRouter.post(
  '/users',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const body = await parseJsonBody(c, AdminCreateUserSchema);
    const email = body.email.toLowerCase();
    const passwordHash = await hashPasswordOrPin(body.password);

    try {
      const created = await prisma.user.create({
        data: {
          email,
          passwordHash,
          displayName: body.displayName,
          role: body.role,
          status: body.status,
          emailVerified: true,
          employeeId: body.employeeId ?? null,
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          status: true,
          emailVerified: true,
          employeeId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'EMAIL_OR_EMPLOYEE_IN_USE',
          'Email or linked employee is already in use.',
        );
      }
      throw err;
    }
  },
);

settingsRouter.patch(
  '/users/:id/role',
  requireAuth,
  requirePermission('employee_shift_role_permissions'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, AdminUpdateUserRoleSchema);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id } });
      if (!existing) {
        throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
      }

      const user = await tx.user.update({
        where: { id },
        data: {
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.employeeId !== undefined
            ? { employeeId: body.employeeId }
            : {}),
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          status: true,
          emailVerified: true,
          employeeId: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      const targetEmployeeId = body.employeeId ?? existing.employeeId;
      if (body.shiftId !== undefined && targetEmployeeId) {
        await tx.employee.update({
          where: { id: targetEmployeeId },
          data: { shiftId: body.shiftId },
        });
      }

      return user;
    });

    emitSseEvent('permissions.updated', id);
    return c.json(updated);
  },
);

// Factory Settings
settingsRouter.get(
  '/factory',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    return c.json(await getFactorySettings());
  },
);

settingsRouter.put(
  '/factory',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const body = await parseJsonBody(c, UpdateFactorySettingsSchema);
    await prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: 'factoryName' },
        update: { value: body.factoryName },
        create: { key: 'factoryName', value: body.factoryName },
      });
      await tx.appSetting.upsert({
        where: { key: 'timezone' },
        update: { value: body.timezone },
        create: { key: 'timezone', value: body.timezone },
      });
    });
    return c.json(body);
  },
);

// JSON Backup Export (secrets excluded)
settingsRouter.get(
  '/backup',
  requireAuth,
  requirePermission('system_settings'),
  async (c) => {
    const [
      settings,
      permissions,
      shifts,
      machines,
      parts,
      gcodes,
      jobs,
      jobTooling,
      operations,
      productionLogs,
      tools,
      toolTypes,
      fasteners,
      materials,
      employees,
      attendanceRecords,
      galleryImages,
      alerts,
      personnelNotes,
      handoffNotes,
      users,
    ] = await Promise.all([
      prisma.appSetting.findMany(),
      prisma.accessPermission.findMany(),
      prisma.shift.findMany(),
      prisma.machine.findMany(),
      prisma.part.findMany(),
      prisma.gCodeFile.findMany(),
      prisma.job.findMany(),
      prisma.jobTooling.findMany(),
      prisma.operation.findMany(),
      prisma.productionLog.findMany(),
      prisma.tool.findMany(),
      prisma.toolType.findMany(),
      prisma.fastener.findMany(),
      prisma.material.findMany(),
      prisma.employee.findMany({
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          jobTitle: true,
          shiftId: true,
          certification: true,
          hourlyRate: true,
          overtimeRate: true,
          status: true,
          assignedMachineId: true,
          clockInTime: true,
          photoPath: true,
        },
      }),
      prisma.attendanceRecord.findMany(),
      prisma.galleryImage.findMany(),
      prisma.alertMessage.findMany(),
      prisma.personnelNote.findMany(),
      prisma.shiftHandoffNote.findMany(),
      prisma.user.findMany({
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          status: true,
          emailVerified: true,
          employeeId: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    return c.json({
      exportedAt: new Date().toISOString(),
      data: {
        settings,
        permissions,
        shifts,
        machines,
        parts,
        gcodes,
        jobs,
        jobTooling,
        operations,
        productionLogs,
        tools,
        toolTypes,
        fasteners,
        materials,
        employees,
        attendanceRecords,
        galleryImages,
        alerts,
        personnelNotes,
        handoffNotes,
        users,
      },
    });
  },
);
