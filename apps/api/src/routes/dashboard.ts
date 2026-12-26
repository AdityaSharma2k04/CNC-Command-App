import { Hono } from 'hono';
import {
  calculateMachineEfficiency,
  calculateOee,
  calculateQualityYield,
  getShiftHourHeaders,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import {
  getFactoryTimezone,
  getTodayIsoDate,
  resolveCurrentActiveShift,
} from '../lib/settings.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const dashboardRouter = new Hono<AppEnv>();

dashboardRouter.get(
  '/',
  requireAuth,
  requirePermission('dashboard'),
  async (c) => {
    const now = new Date();
    const timezone = await getFactoryTimezone();
    const today = await getTodayIsoDate(timezone);
    const activeShiftRes = await resolveCurrentActiveShift(now, timezone);

    const [
      activeShiftsCount,
      machines,
      todayLogs,
      criticalFaultAlerts,
      activeJobs,
    ] = await Promise.all([
      prisma.shift.count({ where: { status: 'active' } }),
      prisma.machine.findMany({
        orderBy: { machineCode: 'asc' },
        include: {
          currentJob: { include: { part: true } },
          currentOperator: {
            select: { id: true, employeeCode: true, fullName: true },
          },
        },
      }),
      prisma.productionLog.findMany({
        where: { shiftDate: today },
        include: {
          job: {
            select: {
              id: true,
              isSystem: true,
              dailyTarget: true,
              part: { select: { cycleTimeMinutes: true } },
            },
          },
        },
      }),
      prisma.alertMessage.findMany({
        where: {
          priority: 'critical',
          acknowledged: false,
          dismissed: false,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.job.findMany({
        where: {
          isSystem: false,
          status: 'in_progress',
        },
        select: {
          id: true,
          dailyTarget: true,
          part: { select: { cycleTimeMinutes: true } },
        },
      }),
    ]);

    const productionLogs = todayLogs.filter(
      (log) => log.logType === 'production' && !log.job.isSystem,
    );

    const goodParts = productionLogs.reduce((sum, l) => sum + l.goodParts, 0);
    const scrapParts = productionLogs.reduce((sum, l) => sum + l.scrapParts, 0);
    const totalParts = goodParts + scrapParts;
    // Include ALL downtime (including J-IDLE system job logs!) in OEE Availability
    const totalDowntimeMinutes = todayLogs.reduce(
      (sum, l) => sum + l.downtimeMinutes,
      0,
    );

    // Weighted average ideal cycle time across today's logged production parts
    let weightedCycleSum = 0;
    let weightedParts = 0;
    for (const log of productionLogs) {
      const cycle = log.job.part.cycleTimeMinutes ?? 0;
      const parts = log.goodParts + log.scrapParts;
      if (cycle > 0 && parts > 0) {
        weightedCycleSum += cycle * parts;
        weightedParts += parts;
      }
    }
    let idealCycleTimeMin =
      weightedParts > 0 ? weightedCycleSum / weightedParts : 0;
    if (idealCycleTimeMin <= 0 && activeJobs.length > 0) {
      const validCycles = activeJobs
        .map((j) => j.part.cycleTimeMinutes ?? 0)
        .filter((v) => v > 0);
      if (validCycles.length > 0) {
        idealCycleTimeMin =
          validCycles.reduce((s, v) => s + v, 0) / validCycles.length;
      }
    }

    const plannedShiftMinutes = Math.max(1, machines.length) * 480;
    const oee = calculateOee({
      plannedShiftMinutes,
      downtimeMinutes: totalDowntimeMinutes,
      idealCycleTimeMin,
      goodParts,
      scrapParts,
    });

    const sumDailyTarget = activeJobs.reduce(
      (sum, j) => sum + (j.dailyTarget > 0 ? j.dailyTarget : 120),
      0,
    );
    const targetAttainment = calculateMachineEfficiency(
      goodParts,
      sumDailyTarget > 0 ? sumDailyTarget : 120,
    );
    const qualityYield = calculateQualityYield(goodParts, scrapParts);

    const maintenanceThreshold = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const maintenanceDue = machines
      .filter(
        (m) =>
          m.nextMaintenanceAt !== null &&
          m.nextMaintenanceAt.getTime() <= maintenanceThreshold.getTime(),
      )
      .map((m) => ({
        machineId: m.id,
        machineCode: m.machineCode,
        name: m.name,
        nextMaintenanceAt: m.nextMaintenanceAt?.toISOString() ?? null,
        overdue:
          m.nextMaintenanceAt !== null &&
          m.nextMaintenanceAt.getTime() < now.getTime(),
      }));

    const fleet = machines.map((m) => {
      const activeJob =
        m.currentJob && !m.currentJob.isSystem ? m.currentJob : null;
      const hourlyBuckets = Array.from({ length: 8 }, () => 0);
      for (const log of productionLogs) {
        if (log.machineId !== m.id) continue;
        if (
          activeShiftRes &&
          log.shiftId !== activeShiftRes.shift.id
        ) {
          continue;
        }
        if (log.hourBucket >= 0 && log.hourBucket <= 7) {
          hourlyBuckets[log.hourBucket] += log.goodParts;
        }
      }
      return {
        id: m.id,
        machineCode: m.machineCode,
        name: m.name,
        displayLabel: m.displayLabel,
        type: m.type,
        status: m.status,
        errorCode: m.errorCode,
        errorMessage: m.errorMessage,
        faultAcknowledged: m.faultAcknowledged,
        currentOperator: m.currentOperator,
        activeJob: activeJob
          ? {
              id: activeJob.id,
              jobNumber: activeJob.jobNumber,
              partName: activeJob.part.name,
              partNumber: activeJob.partNumberSnapshot,
              quantity: activeJob.quantity,
              completedQuantity: activeJob.completedQuantity,
              scrapQuantity: activeJob.scrapQuantity,
              dailyTarget: activeJob.dailyTarget,
              dailyCompleted: activeJob.dailyCompleted,
            }
          : null,
        hourlyOutput: hourlyBuckets,
      };
    });

    const runningMachines = machines.filter((m) => m.status === 'running').length;

    return c.json({
      date: today,
      timezone,
      activeShiftsCount,
      activeShift: activeShiftRes
        ? {
            id: activeShiftRes.shift.id,
            name: activeShiftRes.shift.name,
            startTime: activeShiftRes.shift.startTime,
            endTime: activeShiftRes.shift.endTime,
            shiftDate: activeShiftRes.shiftDate,
            hourHeaders: getShiftHourHeaders(activeShiftRes.shift.startTime),
          }
        : null,
      kpis: {
        goodParts,
        scrapParts,
        totalParts,
        qualityYield,
        targetAttainment,
        oee: oee.oee,
        availabilityPercent: oee.availabilityPercent,
        performancePercent: oee.performancePercent,
        qualityPercent: oee.qualityPercent,
        runningMachines,
        totalMachines: machines.length,
      },
      alerts: {
        maintenanceDue,
        criticalFaults: criticalFaultAlerts,
      },
      fleet,
    });
  },
);
