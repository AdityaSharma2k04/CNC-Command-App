import { Hono } from 'hono';
import {
  ReportsQuerySchema,
  addDaysToIsoDate,
  calculateMachineEfficiency,
  calculateOee,
  calculateQualityYield,
  calculateShiftTarget,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { parseQuery } from '../lib/http.js';
import { getFactoryTimezone, getTodayIsoDate } from '../lib/settings.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const reportsRouter = new Hono<AppEnv>();

reportsRouter.get(
  '/monthly',
  requireAuth,
  requirePermission('monthly_operational_report'),
  async (c) => {
    const query = parseQuery(c, ReportsQuerySchema);
    const timezone = await getFactoryTimezone();
    const toDate = query.to ?? (await getTodayIsoDate(timezone));
    const fromDate = query.from ?? addDaysToIsoDate(toDate, -30);

    const [activeShiftsCount, machines, logs, attendance] = await Promise.all([
      prisma.shift.count({ where: { status: 'active' } }),
      prisma.machine.findMany({ orderBy: { machineCode: 'asc' } }),
      prisma.productionLog.findMany({
        where: {
          shiftDate: { gte: fromDate, lte: toDate },
        },
        include: {
          job: {
            select: {
              id: true,
              dailyTarget: true,
              isSystem: true,
              part: { select: { cycleTimeMinutes: true } },
            },
          },
          machine: { select: { id: true, machineCode: true, name: true } },
          shift: { select: { id: true, name: true } },
        },
        orderBy: { shiftDate: 'asc' },
      }),
      prisma.attendanceRecord.findMany({
        where: { shiftDate: { gte: fromDate, lte: toDate } },
        include: {
          employee: {
            select: { id: true, employeeCode: true, fullName: true, jobTitle: true },
          },
        },
      }),
    ]);

    const productionLogs = logs.filter(
      (l) => l.logType === 'production' && !l.job.isSystem,
    );
    const goodParts = productionLogs.reduce((s, l) => s + l.goodParts, 0);
    const scrapParts = productionLogs.reduce((s, l) => s + l.scrapParts, 0);
    const totalDowntime = logs.reduce((s, l) => s + l.downtimeMinutes, 0);

    const distinctDays = Math.max(
      1,
      new Set(logs.map((l) => l.shiftDate)).size,
    );
    const plannedMinutes = Math.max(1, machines.length) * 480 * distinctDays;

    let weightedCycle = 0;
    let weightedParts = 0;
    for (const l of productionLogs) {
      const cycle = l.job.part.cycleTimeMinutes ?? 0;
      const parts = l.goodParts + l.scrapParts;
      if (cycle > 0 && parts > 0) {
        weightedCycle += cycle * parts;
        weightedParts += parts;
      }
    }
    const idealCycleTimeMin =
      weightedParts > 0 ? weightedCycle / weightedParts : 0;

    const oee = calculateOee({
      plannedShiftMinutes: plannedMinutes,
      downtimeMinutes: totalDowntime,
      idealCycleTimeMin,
      goodParts,
      scrapParts,
    });

    // Machine breakdown + Produced vs Target
    const machineMap = new Map<
      string,
      {
        machineId: string;
        machineCode: string;
        name: string;
        produced: number;
        scrap: number;
        downtimeMinutes: number;
        target: number;
        seenJobShiftDays: Set<string>;
      }
    >();
    for (const m of machines) {
      machineMap.set(m.id, {
        machineId: m.id,
        machineCode: m.machineCode,
        name: m.name,
        produced: 0,
        scrap: 0,
        downtimeMinutes: 0,
        target: 0,
        seenJobShiftDays: new Set(),
      });
    }

    for (const l of logs) {
      const entry = machineMap.get(l.machineId);
      if (!entry) continue;
      entry.downtimeMinutes += l.downtimeMinutes;
      if (l.logType === 'production' && !l.job.isSystem) {
        entry.produced += l.goodParts;
        entry.scrap += l.scrapParts;
        const tKey = `${l.jobId}:${l.shiftId}:${l.shiftDate}`;
        if (!entry.seenJobShiftDays.has(tKey)) {
          entry.seenJobShiftDays.add(tKey);
          entry.target += calculateShiftTarget(
            l.job.dailyTarget,
            activeShiftsCount,
          );
        }
      }
    }

    const machineBreakdown = Array.from(machineMap.values()).map((m) => ({
      machineId: m.machineId,
      machineCode: m.machineCode,
      name: m.name,
      produced: m.produced,
      scrap: m.scrap,
      target: m.target,
      efficiency: calculateMachineEfficiency(m.produced, m.target),
      qualityYield: calculateQualityYield(m.produced, m.scrap),
      downtimeMinutes: m.downtimeMinutes,
    }));

    const totalTarget = machineBreakdown.reduce((s, m) => s + m.target, 0);
    const targetAttainment = calculateMachineEfficiency(goodParts, totalTarget);

    // Daily Yield Trend
    const dayMap = new Map<string, { good: number; scrap: number }>();
    for (const l of productionLogs) {
      const d = dayMap.get(l.shiftDate) ?? { good: 0, scrap: 0 };
      d.good += l.goodParts;
      d.scrap += l.scrapParts;
      dayMap.set(l.shiftDate, d);
    }
    const dailyYieldTrend = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        goodParts: v.good,
        scrapParts: v.scrap,
        qualityYield: calculateQualityYield(v.good, v.scrap),
      }));

    // Operator attendance summary
    const attMap = new Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        fullName: string;
        jobTitle: string;
        shiftsLogged: number;
        totalMinutes: number;
      }
    >();
    for (const rec of attendance) {
      const item = attMap.get(rec.employeeId) ?? {
        employeeId: rec.employeeId,
        employeeCode: rec.employee.employeeCode,
        fullName: rec.employee.fullName,
        jobTitle: rec.employee.jobTitle,
        shiftsLogged: 0,
        totalMinutes: 0,
      };
      item.shiftsLogged += 1;
      if (rec.clockOut) {
        item.totalMinutes += Math.max(
          0,
          Math.round((rec.clockOut.getTime() - rec.clockIn.getTime()) / 60000),
        );
      }
      attMap.set(rec.employeeId, item);
    }

    return c.json({
      from: fromDate,
      to: toDate,
      kpis: {
        goodParts,
        scrapParts,
        qualityYield: calculateQualityYield(goodParts, scrapParts),
        targetAttainment,
        availabilityPercent: oee.availabilityPercent,
        performancePercent: oee.performancePercent,
        qualityPercent: oee.qualityPercent,
        oeePercent: oee.oee,
      },
      machineBreakdown,
      dailyYieldTrend,
      operatorAttendance: Array.from(attMap.values()),
    });
  },
);

reportsRouter.get(
  '/shift-comparison',
  requireAuth,
  requirePermission('shift_comparative_analysis'),
  async (c) => {
    const query = parseQuery(c, ReportsQuerySchema);
    const timezone = await getFactoryTimezone();
    const toDate = query.to ?? (await getTodayIsoDate(timezone));
    const fromDate = query.from ?? addDaysToIsoDate(toDate, -30);

    const [shifts, logs] = await Promise.all([
      prisma.shift.findMany({ orderBy: { startTime: 'asc' } }),
      prisma.productionLog.findMany({
        where: { shiftDate: { gte: fromDate, lte: toDate } },
        include: {
          job: { select: { id: true, dailyTarget: true, isSystem: true } },
        },
      }),
    ]);

    const activeShiftsCount = Math.max(
      1,
      shifts.filter((s) => s.status === 'active').length,
    );

    const comparison = shifts.map((shift) => {
      const shiftLogs = logs.filter((l) => l.shiftId === shift.id);
      const prodLogs = shiftLogs.filter(
        (l) => l.logType === 'production' && !l.job.isSystem,
      );
      const goodParts = prodLogs.reduce((s, l) => s + l.goodParts, 0);
      const scrapParts = prodLogs.reduce((s, l) => s + l.scrapParts, 0);
      const downtimeMinutes = shiftLogs.reduce(
        (s, l) => s + l.downtimeMinutes,
        0,
      );

      const seen = new Set<string>();
      let target = 0;
      for (const l of prodLogs) {
        const key = `${l.machineId}:${l.jobId}:${l.shiftDate}`;
        if (!seen.has(key)) {
          seen.add(key);
          target += calculateShiftTarget(l.job.dailyTarget, activeShiftsCount);
        }
      }

      return {
        shiftId: shift.id,
        shiftName: shift.name,
        startTime: shift.startTime,
        endTime: shift.endTime,
        goodParts,
        scrapParts,
        target,
        efficiency: calculateMachineEfficiency(goodParts, target),
        qualityYield: calculateQualityYield(goodParts, scrapParts),
        downtimeMinutes,
      };
    });

    return c.json({ from: fromDate, to: toDate, shifts: comparison });
  },
);
