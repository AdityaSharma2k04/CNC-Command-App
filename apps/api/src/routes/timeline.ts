import { Hono } from 'hono';
import {
  SaveTimelineRowSchema,
  TimelineQuerySchema,
  calculateQualityYield,
  getShiftHourHeaders,
  validateHourBucket,
  type LogType,
  type TimelineMode,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import { HttpError, parseJsonBody, parseQuery } from '../lib/http.js';
import {
  computeBucketWindowUtc,
  getFactoryTimezone,
  getTodayIsoDate,
  resolveCurrentActiveShift,
} from '../lib/settings.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const timelineRouter = new Hono<AppEnv>();

function mapModeToLogType(
  mode?: TimelineMode,
  logType?: LogType,
): LogType {
  if (mode === 'PRODUCTION') return 'production';
  if (mode === 'SETUP LOGGING') return 'setup';
  if (mode === 'STANDBY') return 'downtime';
  return logType ?? 'production';
}

timelineRouter.get(
  '/',
  requireAuth,
  requirePermission('kinetic_production_timeline'),
  async (c) => {
    const query = parseQuery(c, TimelineQuerySchema);
    const timezone = await getFactoryTimezone();
    const activeShiftRes = await resolveCurrentActiveShift(new Date(), timezone);

    const shift = query.shiftId
      ? await prisma.shift.findUnique({ where: { id: query.shiftId } })
      : activeShiftRes?.shift ??
        (await prisma.shift.findFirst({
          where: { status: 'active' },
          orderBy: { startTime: 'asc' },
        }));

    if (!shift) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'No active shift found.');
    }

    const shiftDate =
      query.date ??
      (activeShiftRes && activeShiftRes.shift.id === shift.id
        ? activeShiftRes.shiftDate
        : await getTodayIsoDate(timezone));

    const [machines, logs] = await Promise.all([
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
        where: { shiftId: shift.id, shiftDate },
        include: {
          job: {
            select: {
              id: true,
              jobNumber: true,
              isSystem: true,
              part: { select: { id: true, name: true, partNumber: true } },
            },
          },
          operator: {
            select: { id: true, employeeCode: true, fullName: true },
          },
        },
        orderBy: [{ machineId: 'asc' }, { hourBucket: 'asc' }],
      }),
    ]);

    const prodLogs = logs.filter(
      (l) => l.logType === 'production' && !l.job.isSystem,
    );
    const goodTotal = prodLogs.reduce((s, l) => s + l.goodParts, 0);
    const scrapTotal = prodLogs.reduce((s, l) => s + l.scrapParts, 0);

    const rows = machines.map((m) => {
      const machineLogs = logs.filter((l) => l.machineId === m.id);
      const buckets = Array.from({ length: 8 }, (_, bucket) => ({
        hourBucket: bucket,
        logs: machineLogs.filter((l) => l.hourBucket === bucket),
      }));
      return {
        machine: {
          id: m.id,
          machineCode: m.machineCode,
          name: m.name,
          status: m.status,
          currentJobId: m.currentJobId,
          currentJob:
            m.currentJob && !m.currentJob.isSystem ? m.currentJob : null,
          currentOperator: m.currentOperator,
        },
        buckets,
      };
    });

    return c.json({
      shift,
      shiftDate,
      timezone,
      hourHeaders: getShiftHourHeaders(shift.startTime),
      qualityYield: calculateQualityYield(goodTotal, scrapTotal),
      goodTotal,
      scrapTotal,
      rows,
    });
  },
);

timelineRouter.post(
  '/save-row',
  requireAuth,
  requirePermission('kinetic_production_timeline'),
  async (c) => {
    const body = await parseJsonBody(c, SaveTimelineRowSchema);
    const auth = c.get('auth');
    const logType = mapModeToLogType(body.mode, body.logType);

    // Strictly validate every hourBucket 0..7 (Spec Section 5 item 5)
    for (const entry of body.entries) {
      try {
        validateHourBucket(entry.hourBucket);
      } catch (err) {
        throw new HttpError(
          400,
          'INVALID_SHIFT_HOUR_BUCKET',
          err instanceof Error ? err.message : 'Invalid hourBucket.',
        );
      }
    }

    const [machine, shift, timezone] = await Promise.all([
      prisma.machine.findUnique({ where: { id: body.machineId } }),
      prisma.shift.findUnique({ where: { id: body.shiftId } }),
      getFactoryTimezone(),
    ]);

    if (!machine) {
      throw new HttpError(404, 'MACHINE_NOT_FOUND', 'Machine not found.');
    }
    if (!shift) {
      throw new HttpError(404, 'SHIFT_NOT_FOUND', 'Shift not found.');
    }

    const today = await getTodayIsoDate(timezone);
    const effectiveEmployeeId = auth.actingEmployeeId ?? auth.employeeId;

    // Resolve job (STANDBY/downtime on idle machine attaches to J-IDLE — Spec Section 10 item 5)
    let targetJob = body.jobId
      ? await prisma.job.findUnique({ where: { id: body.jobId } })
      : machine.currentJobId
        ? await prisma.job.findUnique({ where: { id: machine.currentJobId } })
        : null;

    if (!targetJob && logType === 'downtime') {
      targetJob = await prisma.job.findUnique({
        where: { jobNumber: 'J-IDLE' },
      });
    }

    if (!targetJob) {
      throw new HttpError(
        400,
        'NO_ACTIVE_JOB',
        'No active job on this machine. Provide jobId or log STANDBY downtime.',
      );
    }

    const resolvedJob = targetJob;

    const result = await prisma.$transaction(async (tx) => {
      const savedLogs = [];
      for (const entry of body.entries) {
        const { startTime, endTime } = computeBucketWindowUtc(
          body.shiftDate,
          shift.startTime,
          entry.hourBucket,
          timezone,
        );
        const log = await tx.productionLog.upsert({
          where: {
            machineId_jobId_shiftId_shiftDate_hourBucket_logType: {
              machineId: machine.id,
              jobId: resolvedJob.id,
              shiftId: shift.id,
              shiftDate: body.shiftDate,
              hourBucket: entry.hourBucket,
              logType,
            },
          },
          update: {
            jobNumberSnapshot: resolvedJob.jobNumber,
            operatorId: entry.operatorId ?? effectiveEmployeeId ?? null,
            operationId: entry.operationId ?? null,
            goodParts: entry.goodParts,
            scrapParts: entry.scrapParts,
            scrapReason: entry.scrapReason ?? null,
            downtimeMinutes: entry.downtimeMinutes,
            downtimeReason: entry.downtimeReason ?? null,
            notes: entry.notes ?? null,
            startTime,
            endTime,
          },
          create: {
            machineId: machine.id,
            jobId: resolvedJob.id,
            jobNumberSnapshot: resolvedJob.jobNumber,
            operatorId: entry.operatorId ?? effectiveEmployeeId ?? null,
            shiftId: shift.id,
            operationId: entry.operationId ?? null,
            shiftDate: body.shiftDate,
            hourBucket: entry.hourBucket,
            goodParts: entry.goodParts,
            scrapParts: entry.scrapParts,
            scrapReason: entry.scrapReason ?? null,
            downtimeMinutes: entry.downtimeMinutes,
            downtimeReason: entry.downtimeReason ?? null,
            notes: entry.notes ?? null,
            logType,
            startTime,
            endTime,
          },
        });
        savedLogs.push(log);
      }

      let updatedJob = resolvedJob;
      if (!resolvedJob.isSystem) {
        const [allAgg, todayAgg] = await Promise.all([
          tx.productionLog.aggregate({
            where: { jobId: resolvedJob.id, logType: 'production' },
            _sum: { goodParts: true, scrapParts: true },
          }),
          tx.productionLog.aggregate({
            where: {
              jobId: resolvedJob.id,
              logType: 'production',
              shiftDate: today,
            },
            _sum: { goodParts: true },
          }),
        ]);
        updatedJob = await tx.job.update({
          where: { id: resolvedJob.id },
          data: {
            completedQuantity: allAgg._sum.goodParts ?? 0,
            scrapQuantity: allAgg._sum.scrapParts ?? 0,
            dailyCompleted: todayAgg._sum.goodParts ?? 0,
          },
        });
      }

      return { logs: savedLogs, job: updatedJob };
    });

    emitSseEvent('timeline.updated', machine.id);
    emitSseEvent('job.updated', resolvedJob.id);

    return c.json({
      ok: true,
      jobId: resolvedJob.id,
      jobNumber: resolvedJob.jobNumber,
      isSystemJob: resolvedJob.isSystem,
      completedQuantity: result.job.completedQuantity,
      scrapQuantity: result.job.scrapQuantity,
      dailyCompleted: result.job.dailyCompleted,
      logs: result.logs,
    });
  },
);
