import { z } from 'zod';
import {
  IsoDateStringSchema,
  JobStatusSchema,
  MeasurementUnitSchema,
  OperationMachineTypeSchema,
  OperationStatusSchema,
  PrioritySchema,
  ToolStatusSchema,
} from './enums';

export const CreateOperationSchema = z.object({
  sequence: z.number().int().positive(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  machineType: OperationMachineTypeSchema,
  machineId: z.string().min(1).nullable().optional(),
  setupTimeMinutes: z.number().nonnegative().nullable().optional(),
  cycleTimeMinutes: z.number().nonnegative().nullable().optional(),
  status: OperationStatusSchema.default('pending'),
  operatorId: z.string().min(1).nullable().optional(),
  tooling: z.string().trim().max(240).nullable().optional(),
});
export type CreateOperationInput = z.infer<typeof CreateOperationSchema>;

export const UpdateOperationSchema = CreateOperationSchema.partial();
export type UpdateOperationInput = z.infer<typeof UpdateOperationSchema>;

export const CreateJobSchema = z.object({
  jobNumber: z.string().trim().min(1).max(64),
  partId: z.string().min(1),
  quantity: z.number().int().positive(),
  machineId: z.string().min(1).nullable().optional(),
  operatorId: z.string().min(1).nullable().optional(),
  shiftId: z.string().min(1).nullable().optional(),
  gcodeFileId: z.string().min(1).nullable().optional(),
  priority: PrioritySchema.default('medium'),
  dueDate: z.string().datetime().nullable().optional(),
  customer: z.string().trim().max(160).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  measurementUnit: MeasurementUnitSchema.default('MM'),
  dailyTarget: z.number().int().positive().default(120),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  remarks: z.string().max(2000).nullable().optional(),
  toolIds: z.array(z.string().min(1)).optional(),
  operations: z.array(CreateOperationSchema).optional(),
});
export type CreateJobInput = z.infer<typeof CreateJobSchema>;

export const UpdateJobSchema = CreateJobSchema.partial().extend({
  status: JobStatusSchema.optional(),
  completedQuantity: z.number().int().nonnegative().optional(),
  scrapQuantity: z.number().int().nonnegative().optional(),
  dailyCompleted: z.number().int().nonnegative().optional(),
});
export type UpdateJobInput = z.infer<typeof UpdateJobSchema>;

export const StartJobRequestSchema = z.object({
  forcePauseExisting: z.boolean().default(false),
});
export type StartJobRequest = z.infer<typeof StartJobRequestSchema>;

export const UpdateJobRemarksSchema = z.object({
  remarks: z.string().max(2000).nullable(),
});
export type UpdateJobRemarksInput = z.infer<typeof UpdateJobRemarksSchema>;

export const AttachGCodeSchema = z.object({
  gcodeFileId: z.string().min(1).nullable(),
});
export type AttachGCodeInput = z.infer<typeof AttachGCodeSchema>;

export const JobToolingResolvedSchema = z.object({
  toolId: z.string(),
  toolCode: z.string(),
  name: z.string(),
  detail: z.string().nullable(),
  status: ToolStatusSchema,
  available: z.boolean(),
  notes: z.string().nullable().optional(),
});
export type JobToolingResolved = z.infer<typeof JobToolingResolvedSchema>;

export const JobHistoryQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: JobStatusSchema.optional(),
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type JobHistoryQuery = z.infer<typeof JobHistoryQuerySchema>;
