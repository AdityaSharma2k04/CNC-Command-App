import { Hono } from 'hono';
import { z } from 'zod';
import {
  AttachGCodeSchema,
  CreateJobSchema,
  CreatePartSchema,
  JobHistoryQuerySchema,
  StartJobRequestSchema,
  UpdateJobRemarksSchema,
  UpdateJobSchema,
  parseGCode,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  isPrismaUniqueError,
  parseJsonBody,
  parseQuery,
} from '../lib/http.js';
import { hasPermission } from '../lib/permissions.js';
import { resolveMediaUrl } from '../lib/storage.js';
import { formatJobTooling } from '../lib/tooling.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const jobsRouter = new Hono<AppEnv>();

const CreateJobWizardSchema = CreateJobSchema.extend({
  partId: z.string().min(1).optional(),
  newPart: CreatePartSchema.optional(),
  partOverrides: z
    .object({
      material: z.string().trim().max(120).nullable().optional(),
      tolerance: z.string().trim().max(80).nullable().optional(),
      cycleTimeMinutes: z.number().nonnegative().nullable().optional(),
      setupTimeMinutes: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
  newGCode: z
    .object({
      fileName: z.string().trim().min(1).max(200),
      content: z.string().min(1),
    })
    .optional(),
}).refine((val) => val.partId !== undefined || val.newPart !== undefined, {
  message: 'Either partId or newPart must be provided.',
});

const jobInclude = {
  part: true,
  machine: {
    select: {
      id: true,
      machineCode: true,
      name: true,
      status: true,
      currentJobId: true,
      currentOperatorId: true,
    },
  },
  operator: {
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      status: true,
      assignedMachineId: true,
    },
  },
  shift: {
    select: { id: true, name: true, startTime: true, endTime: true },
  },
  gcodeFile: {
    select: { id: true, fileName: true, folder: true, linesCount: true, sizeKb: true },
  },
  tooling: {
    include: { tool: true },
  },
  operations: {
    orderBy: { sequence: 'asc' as const },
  },
};

async function formatJob<
  T extends {
    part: { drawingPath: string | null; [k: string]: unknown };
    tooling: Array<{ notes: string | null; tool: Parameters<typeof formatJobTooling>[0][number]['tool'] }>;
    [k: string]: unknown;
  },
>(job: T) {
  const resolvedDrawingUrl = await resolveMediaUrl(job.part.drawingPath);
  return {
    ...job,
    part: {
      ...job.part,
      resolvedDrawingUrl,
    },
    tooling: formatJobTooling(job.tooling),
  };
}

async function assertOperatorOwnsJob(
  userRole: 'admin' | 'lead' | 'operator',
  employeeId: string | null,
  actingEmployeeId: string | null,
  job: {
    operatorId: string | null;
    machineId: string | null;
    machine: { currentOperatorId: string | null } | null;
  },
): Promise<void> {
  if (await hasPermission(userRole, 'job_scheduler')) {
    return;
  }

  const effectiveEmployeeId = actingEmployeeId ?? employeeId;
  if (!effectiveEmployeeId) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      'Operator account has no linked or acting employee for ownership check.',
    );
  }

  if (job.operatorId === effectiveEmployeeId) {
    return;
  }
  if (job.machine?.currentOperatorId === effectiveEmployeeId) {
    return;
  }

  if (job.machineId) {
    const emp = await prisma.employee.findUnique({
      where: { id: effectiveEmployeeId },
      select: { assignedMachineId: true },
    });
    if (emp?.assignedMachineId === job.machineId) {
      return;
    }
  }

  throw new HttpError(
    403,
    'FORBIDDEN',
    'Operators may only control jobs on their assigned machine.',
  );
}

jobsRouter.get(
  '/',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const status = c.req.query('status');
    const search = c.req.query('search')?.trim();
    const machineId = c.req.query('machineId');

    const jobs = await prisma.job.findMany({
      where: {
        isSystem: false,
        ...(status && status !== 'all'
          ? {
              status: status as
                | 'pending'
                | 'in_progress'
                | 'completed'
                | 'on_hold'
                | 'cancelled',
            }
          : {}),
        ...(machineId ? { machineId } : {}),
        ...(search
          ? {
              OR: [
                { jobNumber: { contains: search, mode: 'insensitive' } },
                { partNumberSnapshot: { contains: search, mode: 'insensitive' } },
                { customer: { contains: search, mode: 'insensitive' } },
                { part: { name: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: jobInclude,
      orderBy: [{ status: 'asc' }, { jobNumber: 'asc' }],
    });

    const formatted = await Promise.all(jobs.map(formatJob));
    return c.json(formatted);
  },
);

// Must be declared before /:id
jobsRouter.get(
  '/history',
  requireAuth,
  requirePermission('job_history'),
  async (c) => {
    const query = parseQuery(c, JobHistoryQuerySchema);
    const where: Record<string, unknown> = {
      isSystem: false,
    };

    if (query.status) {
      where.status = query.status;
    }
    if (query.search) {
      where.OR = [
        { jobNumber: { contains: query.search, mode: 'insensitive' } },
        { partNumberSnapshot: { contains: query.search, mode: 'insensitive' } },
        { customer: { contains: query.search, mode: 'insensitive' } },
        { part: { name: { contains: query.search, mode: 'insensitive' } } },
      ];
    }
    if (query.from || query.to) {
      const dateFilter: { gte?: Date; lte?: Date } = {};
      if (query.from) dateFilter.gte = new Date(`${query.from}T00:00:00Z`);
      if (query.to) dateFilter.lte = new Date(`${query.to}T23:59:59.999Z`);
      where.OR = [
        { completedDate: dateFilter },
        { startDate: dateFilter },
        { dueDate: dateFilter },
      ];
    }

    const skip = (query.page - 1) * query.pageSize;
    const [total, items] = await Promise.all([
      prisma.job.count({ where }),
      prisma.job.findMany({
        where,
        include: jobInclude,
        orderBy: [{ completedDate: 'desc' }, { jobNumber: 'desc' }],
        skip,
        take: query.pageSize,
      }),
    ]);

    const formatted = await Promise.all(items.map(formatJob));
    return c.json({
      items: formatted,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    });
  },
);

jobsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const job = await prisma.job.findFirst({
      where: { id, isSystem: false },
      include: jobInclude,
    });
    if (!job) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }
    return c.json(await formatJob(job));
  },
);

jobsRouter.post(
  '/',
  requireAuth,
  requirePermission('new_job_creation'),
  async (c) => {
    const body = await parseJsonBody(c, CreateJobWizardSchema);

    try {
      const created = await prisma.$transaction(async (tx) => {
        let partId = body.partId;
        let partNumberSnapshot = '';

        if (body.newPart) {
          const part = await tx.part.create({ data: body.newPart });
          partId = part.id;
          partNumberSnapshot = part.partNumber;
        } else if (partId) {
          const existingPart = await tx.part.findUnique({ where: { id: partId } });
          if (!existingPart || existingPart.isSystem) {
            throw new HttpError(404, 'PART_NOT_FOUND', 'Part not found.');
          }
          if (body.partOverrides) {
            const updatedPart = await tx.part.update({
              where: { id: partId },
              data: body.partOverrides,
            });
            partNumberSnapshot = updatedPart.partNumber;
          } else {
            partNumberSnapshot = existingPart.partNumber;
          }
        } else {
          throw new HttpError(400, 'PART_REQUIRED', 'Part is required.');
        }

        let gcodeFileId = body.gcodeFileId ?? null;
        if (body.newGCode) {
          const parsed = parseGCode(body.newGCode.content);
          const bytes = Buffer.byteLength(body.newGCode.content, 'utf8');
          const gcode = await tx.gCodeFile.upsert({
            where: {
              folder_fileName: {
                folder: '01_Production_Mill',
                fileName: body.newGCode.fileName,
              },
            },
            update: {
              content: body.newGCode.content,
              linesCount: parsed.lineCount,
              sizeKb: Math.round((bytes / 1024) * 100) / 100,
              isActive: true,
            },
            create: {
              folder: '01_Production_Mill',
              fileName: body.newGCode.fileName,
              content: body.newGCode.content,
              linesCount: parsed.lineCount,
              sizeKb: Math.round((bytes / 1024) * 100) / 100,
              isActive: true,
            },
          });
          gcodeFileId = gcode.id;
        }

        const job = await tx.job.create({
          data: {
            jobNumber: body.jobNumber,
            partId,
            partNumberSnapshot,
            quantity: body.quantity,
            machineId: body.machineId ?? null,
            operatorId: body.operatorId ?? null,
            shiftId: body.shiftId ?? null,
            gcodeFileId,
            status: 'pending',
            priority: body.priority,
            dueDate: body.dueDate ? new Date(body.dueDate) : null,
            customer: body.customer ?? null,
            notes: body.notes ?? null,
            measurementUnit: body.measurementUnit,
            dailyTarget: body.dailyTarget,
            tags: body.tags,
            remarks: body.remarks ?? null,
            isSystem: false,
          },
        });

        if (body.toolIds && body.toolIds.length > 0) {
          for (const toolId of new Set(body.toolIds)) {
            await tx.jobTooling.create({
              data: { jobId: job.id, toolId },
            });
          }
        }

        if (body.operations && body.operations.length > 0) {
          for (const op of body.operations) {
            await tx.operation.create({
              data: {
                jobId: job.id,
                sequence: op.sequence,
                name: op.name,
                description: op.description ?? null,
                machineType: op.machineType,
                machineId: op.machineId ?? null,
                setupTimeMinutes: op.setupTimeMinutes ?? null,
                cycleTimeMinutes: op.cycleTimeMinutes ?? null,
                status: op.status,
                operatorId: op.operatorId ?? null,
                tooling: op.tooling ?? null,
              },
            });
          }
        }

        return tx.job.findUniqueOrThrow({
          where: { id: job.id },
          include: jobInclude,
        });
      });

      emitSseEvent('job.updated', created.id);
      return c.json(await formatJob(created), 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'JOB_NUMBER_EXISTS',
          `Job number "${body.jobNumber}" already exists.`,
        );
      }
      throw err;
    }
  },
);

jobsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('job_scheduler'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateJobSchema);
    const { toolIds, operations: _ops, dueDate, ...jobData } = body;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.job.findFirst({
        where: { id, isSystem: false },
      });
      if (!existing) {
        throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }

      await tx.job.update({
        where: { id },
        data: {
          ...jobData,
          ...(dueDate !== undefined
            ? { dueDate: dueDate ? new Date(dueDate) : null }
            : {}),
        },
      });

      if (toolIds !== undefined) {
        await tx.jobTooling.deleteMany({ where: { jobId: id } });
        for (const toolId of new Set(toolIds)) {
          await tx.jobTooling.create({
            data: { jobId: id, toolId },
          });
        }
      }

      return tx.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
    });

    emitSseEvent('job.updated', updated.id);
    return c.json(await formatJob(updated));
  },
);

jobsRouter.patch(
  '/:id/remarks',
  requireAuth,
  requirePermission('job_history'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateJobRemarksSchema);
    const existing = await prisma.job.findFirst({
      where: { id, isSystem: false },
    });
    if (!existing) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }
    const updated = await prisma.job.update({
      where: { id },
      data: { remarks: body.remarks },
      include: jobInclude,
    });
    emitSseEvent('job.updated', updated.id);
    return c.json(await formatJob(updated));
  },
);

jobsRouter.post(
  '/:id/attach-gcode',
  requireAuth,
  requirePermission('g_code_program_attachment'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, AttachGCodeSchema);
    const existing = await prisma.job.findFirst({
      where: { id, isSystem: false },
    });
    if (!existing) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }
    if (body.gcodeFileId) {
      const gc = await prisma.gCodeFile.findUnique({
        where: { id: body.gcodeFileId },
      });
      if (!gc) {
        throw new HttpError(404, 'GCODE_NOT_FOUND', 'G-Code file not found.');
      }
    }
    const updated = await prisma.job.update({
      where: { id },
      data: { gcodeFileId: body.gcodeFileId },
      include: jobInclude,
    });
    emitSseEvent('job.updated', updated.id);
    return c.json(await formatJob(updated));
  },
);

jobsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('job_scheduler'),
  async (c) => {
    const id = c.req.param('id');
    await prisma.$transaction(async (tx) => {
      const existing = await tx.job.findFirst({
        where: { id, isSystem: false },
      });
      if (!existing) {
        throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      await tx.machine.updateMany({
        where: { currentJobId: id },
        data: { currentJobId: null, currentOperatorId: null, status: 'idle' },
      });
      await tx.job.delete({ where: { id } });
    });
    emitSseEvent('job.updated', id);
    emitSseEvent('machine.updated');
    return c.json({ ok: true });
  },
);

// Cascading State Machine: START / PAUSE / RESUME / COMPLETE
jobsRouter.post(
  '/:id/start',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const auth = c.get('auth');
    const raw = await c.req.text();
    let forcePauseExisting = false;
    if (raw.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
      }
      const parsed = StartJobRequestSchema.safeParse(json);
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid start payload.');
      }
      forcePauseExisting = parsed.data.forcePauseExisting;
    }

    const existingJob = await prisma.job.findFirst({
      where: { id, isSystem: false },
      include: { machine: true },
    });
    if (!existingJob) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }

    await assertOperatorOwnsJob(
      auth.role,
      auth.employeeId,
      auth.actingEmployeeId,
      existingJob,
    );

    if (!existingJob.machineId) {
      throw new HttpError(
        400,
        'MACHINE_REQUIRED',
        'Assign a machine to this job before starting.',
      );
    }

    const now = new Date();
    const machineId = existingJob.machineId;
    const effectiveOperatorId =
      existingJob.operatorId ?? auth.actingEmployeeId ?? auth.employeeId;

    const updated = await prisma.$transaction(async (tx) => {
      const conflictingJobs = await tx.job.findMany({
        where: {
          machineId,
          status: 'in_progress',
          isSystem: false,
          id: { not: id },
        },
        select: { id: true, jobNumber: true },
      });

      if (conflictingJobs.length > 0) {
        if (!forcePauseExisting) {
          throw new HttpError(
            409,
            'MACHINE_JOB_CONFLICT',
            `Machine already has active job ${conflictingJobs[0].jobNumber}. Pass forcePauseExisting: true to pause it.`,
            { conflictingJobIds: conflictingJobs.map((j) => j.id) },
          );
        }

        await tx.job.updateMany({
          where: { id: { in: conflictingJobs.map((j) => j.id) } },
          data: { status: 'on_hold' },
        });
      }

      await tx.job.update({
        where: { id },
        data: {
          status: 'in_progress',
          startDate: existingJob.startDate ?? now,
        },
      });

      await tx.machine.update({
        where: { id: machineId },
        data: {
          status: 'running',
          currentJobId: id,
          currentOperatorId: effectiveOperatorId,
        },
      });

      return tx.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
    });

    emitSseEvent('job.updated', id);
    emitSseEvent('machine.updated', machineId);
    return c.json(await formatJob(updated));
  },
);

jobsRouter.post(
  '/:id/pause',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const auth = c.get('auth');
    const existingJob = await prisma.job.findFirst({
      where: { id, isSystem: false },
      include: { machine: true },
    });
    if (!existingJob) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }

    await assertOperatorOwnsJob(
      auth.role,
      auth.employeeId,
      auth.actingEmployeeId,
      existingJob,
    );

    const updated = await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id },
        data: { status: 'on_hold' },
      });

      if (existingJob.machineId) {
        await tx.machine.updateMany({
          where: { id: existingJob.machineId, currentJobId: id },
          data: { status: 'idle' },
        });
      }

      return tx.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
    });

    emitSseEvent('job.updated', id);
    if (existingJob.machineId) {
      emitSseEvent('machine.updated', existingJob.machineId);
    }
    return c.json(await formatJob(updated));
  },
);

jobsRouter.post(
  '/:id/resume',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const auth = c.get('auth');
    const raw = await c.req.text();
    let forcePauseExisting = false;
    if (raw.trim().length > 0) {
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
      }
      const parsed = StartJobRequestSchema.safeParse(json);
      if (parsed.success) {
        forcePauseExisting = parsed.data.forcePauseExisting;
      }
    }

    const existingJob = await prisma.job.findFirst({
      where: { id, isSystem: false },
      include: { machine: true },
    });
    if (!existingJob) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }

    await assertOperatorOwnsJob(
      auth.role,
      auth.employeeId,
      auth.actingEmployeeId,
      existingJob,
    );

    const updated = await prisma.$transaction(async (tx) => {
      if (existingJob.machineId) {
        const conflicting = await tx.job.findMany({
          where: {
            machineId: existingJob.machineId,
            status: 'in_progress',
            isSystem: false,
            id: { not: id },
          },
          select: { id: true, jobNumber: true },
        });
        if (conflicting.length > 0) {
          if (!forcePauseExisting) {
            throw new HttpError(
              409,
              'MACHINE_JOB_CONFLICT',
              `Machine already has active job ${conflicting[0].jobNumber}.`,
            );
          }
          await tx.job.updateMany({
            where: { id: { in: conflicting.map((j) => j.id) } },
            data: { status: 'on_hold' },
          });
        }
        await tx.machine.update({
          where: { id: existingJob.machineId },
          data: {
            status: 'running',
            currentJobId: id,
            currentOperatorId:
              existingJob.operatorId ?? auth.actingEmployeeId ?? auth.employeeId,
          },
        });
      }

      await tx.job.update({
        where: { id },
        data: { status: 'in_progress' },
      });

      return tx.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
    });

    emitSseEvent('job.updated', id);
    if (existingJob.machineId) {
      emitSseEvent('machine.updated', existingJob.machineId);
    }
    return c.json(await formatJob(updated));
  },
);

jobsRouter.post(
  '/:id/complete',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const auth = c.get('auth');
    const existingJob = await prisma.job.findFirst({
      where: { id, isSystem: false },
      include: { machine: true },
    });
    if (!existingJob) {
      throw new HttpError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }

    await assertOperatorOwnsJob(
      auth.role,
      auth.employeeId,
      auth.actingEmployeeId,
      existingJob,
    );

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id },
        data: {
          status: 'completed',
          completedDate: now,
        },
      });

      if (existingJob.machineId) {
        await tx.machine.updateMany({
          where: { id: existingJob.machineId, currentJobId: id },
          data: {
            status: 'idle',
            currentJobId: null,
            currentOperatorId: null,
          },
        });
      }

      return tx.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
    });

    emitSseEvent('job.updated', id);
    if (existingJob.machineId) {
      emitSseEvent('machine.updated', existingJob.machineId);
    }
    return c.json(await formatJob(updated));
  },
);
