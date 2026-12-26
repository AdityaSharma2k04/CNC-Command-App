import { Hono } from 'hono';
import {
  CreateHandoffNoteSchema,
  HandoffNotesQuerySchema,
  ProductionLogQuerySchema,
  calculateShiftEfficiency,
  calculateShiftTarget,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { HttpError, parseJsonBody, parseQuery } from '../lib/http.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const productionLogsRouter = new Hono<AppEnv>();

productionLogsRouter.get(
  '/',
  requireAuth,
  requirePermission('production_log'),
  async (c) => {
    const query = parseQuery(c, ProductionLogQuerySchema);
    const activeShiftsCount = await prisma.shift.count({
      where: { status: 'active' },
    });

    const shiftDateFilter: { gte?: string; lte?: string } = {};
    if (query.from) shiftDateFilter.gte = query.from;
    if (query.to) shiftDateFilter.lte = query.to;

    const logs = await prisma.productionLog.findMany({
      where: {
        ...(query.machineId ? { machineId: query.machineId } : {}),
        ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        ...(query.date ? { shiftDate: query.date } : {}),
        ...(query.from || query.to ? { shiftDate: shiftDateFilter } : {}),
        ...(query.logType ? { logType: query.logType } : {}),
      },
      include: {
        machine: {
          select: { id: true, machineCode: true, name: true, status: true },
        },
        shift: {
          select: { id: true, name: true, startTime: true, endTime: true },
        },
        job: {
          select: {
            id: true,
            jobNumber: true,
            dailyTarget: true,
            isSystem: true,
            part: {
              select: { id: true, name: true, partNumber: true, cycleTimeMinutes: true },
            },
          },
        },
        operator: {
          select: { id: true, employeeCode: true, fullName: true },
        },
      },
      orderBy: [{ shiftDate: 'desc' }, { machineId: 'asc' }, { hourBucket: 'asc' }],
    });

    // Group per machine + shiftDate + shift
    const groupMap = new Map<
      string,
      {
        machineId: string;
        machineCode: string;
        machineName: string;
        status: string;
        shiftDate: string;
        shiftId: string;
        shiftName: string;
        activePart: string | null;
        cycleTimeMinutes: number | null;
        operatorName: string | null;
        dailyTarget: number;
        totalGood: number;
        totalScrap: number;
        downtimeMinutes: number;
        hourlyBuckets: number[];
        logs: typeof logs;
      }
    >();

    for (const log of logs) {
      const key = `${log.machineId}:${log.shiftDate}:${log.shiftId}`;
      let group = groupMap.get(key);
      if (!group) {
        group = {
          machineId: log.machineId,
          machineCode: log.machine.machineCode,
          machineName: log.machine.name,
          status: log.machine.status,
          shiftDate: log.shiftDate,
          shiftId: log.shiftId,
          shiftName: log.shift.name,
          activePart: log.job.isSystem ? null : log.job.part.name,
          cycleTimeMinutes: log.job.part.cycleTimeMinutes,
          operatorName: log.operator?.fullName ?? null,
          dailyTarget: log.job.isSystem ? 0 : log.job.dailyTarget,
          totalGood: 0,
          totalScrap: 0,
          downtimeMinutes: 0,
          hourlyBuckets: Array.from({ length: 8 }, () => 0),
          logs: [],
        };
        groupMap.set(key, group);
      }

      if (!log.job.isSystem && log.logType === 'production') {
        group.totalGood += log.goodParts;
        group.totalScrap += log.scrapParts;
        if (log.hourBucket >= 0 && log.hourBucket <= 7) {
          group.hourlyBuckets[log.hourBucket] += log.goodParts;
        }
        if (!group.activePart) group.activePart = log.job.part.name;
        if (group.dailyTarget === 0) group.dailyTarget = log.job.dailyTarget;
      }
      group.downtimeMinutes += log.downtimeMinutes;
      group.logs.push(log);
    }

    const rows = Array.from(groupMap.values()).map((g) => {
      const shiftTarget = calculateShiftTarget(g.dailyTarget, activeShiftsCount);
      return {
        ...g,
        shiftTarget,
        efficiency: calculateShiftEfficiency(g.totalGood, shiftTarget),
      };
    });

    return c.json({ rows, logs });
  },
);

productionLogsRouter.get(
  '/analytics',
  requireAuth,
  requirePermission('production_log'),
  async (c) => {
    const machineId = c.req.query('machineId');
    const logs = await prisma.productionLog.findMany({
      where: {
        ...(machineId ? { machineId } : {}),
        job: { isSystem: false },
        logType: 'production',
      },
      include: {
        shift: { select: { id: true, name: true } },
      },
    });

    const shiftMap = new Map<
      string,
      { shiftId: string; shiftName: string; goodParts: number; scrapParts: number }
    >();
    const hourlyBreakdown = Array.from({ length: 8 }, (_, bucket) => ({
      hour: `H${bucket + 1}`,
      hourBucket: bucket,
      goodParts: 0,
      scrapParts: 0,
      downtimeMinutes: 0,
    }));

    for (const log of logs) {
      let s = shiftMap.get(log.shiftId);
      if (!s) {
        s = {
          shiftId: log.shiftId,
          shiftName: log.shift.name,
          goodParts: 0,
          scrapParts: 0,
        };
        shiftMap.set(log.shiftId, s);
      }
      s.goodParts += log.goodParts;
      s.scrapParts += log.scrapParts;

      if (log.hourBucket >= 0 && log.hourBucket <= 7) {
        hourlyBreakdown[log.hourBucket].goodParts += log.goodParts;
        hourlyBreakdown[log.hourBucket].scrapParts += log.scrapParts;
        hourlyBreakdown[log.hourBucket].downtimeMinutes += log.downtimeMinutes;
      }
    }

    return c.json({
      shiftComparison: Array.from(shiftMap.values()),
      hourlyBreakdown,
    });
  },
);

// 24th table: ShiftHandoffNote (Spec Section 10 items 6 & 14)
productionLogsRouter.get(
  '/handoff-notes',
  requireAuth,
  requirePermission('shift_handoff_log'),
  async (c) => {
    const query = parseQuery(c, HandoffNotesQuerySchema);
    const notes = await prisma.shiftHandoffNote.findMany({
      where: {
        ...(query.machineId ? { machineId: query.machineId } : {}),
        ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        ...(query.shiftDate ? { shiftDate: query.shiftDate } : {}),
      },
      include: {
        machine: { select: { id: true, machineCode: true, name: true } },
        shift: { select: { id: true, name: true } },
        employee: { select: { id: true, employeeCode: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return c.json(notes);
  },
);

productionLogsRouter.post(
  '/handoff-note',
  requireAuth,
  requirePermission('shift_handoff_log'),
  async (c) => {
    const auth = c.get('auth');
    const body = await parseJsonBody(c, CreateHandoffNoteSchema);

    const shift = await prisma.shift.findUnique({ where: { id: body.shiftId } });
    if (!shift) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
    }

    const created = await prisma.shiftHandoffNote.create({
      data: {
        machineId: body.machineId ?? null,
        shiftId: body.shiftId,
        shiftDate: body.shiftDate,
        authorId: auth.userId,
        authorName: auth.displayName,
        employeeId: body.employeeId ?? auth.actingEmployeeId ?? auth.employeeId,
        note: body.note,
      },
    });
    return c.json(created, 201);
  },
);
