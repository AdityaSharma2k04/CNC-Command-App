import { z } from 'zod';
import { IsoDateStringSchema, LogTypeSchema, TimelineModeSchema } from './enums';

export const TimelineQuerySchema = z.object({
  date: IsoDateStringSchema.optional(),
  shiftId: z.string().min(1).optional(),
});
export type TimelineQuery = z.infer<typeof TimelineQuerySchema>;

export const TimelineCellEntrySchema = z.object({
  hourBucket: z
    .number()
    .int()
    .min(0, 'INVALID_SHIFT_HOUR_BUCKET: hourBucket must be >= 0')
    .max(7, 'INVALID_SHIFT_HOUR_BUCKET: hourBucket must be <= 7'),
  goodParts: z.number().int().min(0).default(0),
  scrapParts: z.number().int().min(0).default(0),
  scrapReason: z.string().trim().max(240).nullable().optional(),
  downtimeMinutes: z.number().int().min(0).max(60).default(0),
  downtimeReason: z.string().trim().max(240).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  operatorId: z.string().min(1).nullable().optional(),
  operationId: z.string().min(1).nullable().optional(),
});
export type TimelineCellEntry = z.infer<typeof TimelineCellEntrySchema>;

export const SaveTimelineRowSchema = z
  .object({
    machineId: z.string().min(1),
    jobId: z.string().min(1).optional(),
    shiftId: z.string().min(1),
    shiftDate: IsoDateStringSchema,
    mode: TimelineModeSchema.optional(),
    logType: LogTypeSchema.optional(),
    entries: z.array(TimelineCellEntrySchema).min(1).max(8),
  })
  .refine((val) => val.mode !== undefined || val.logType !== undefined, {
    message: 'Either mode or logType must be provided',
  });
export type SaveTimelineRowInput = z.infer<typeof SaveTimelineRowSchema>;

export const MachineSetupToggleSchema = z.object({
  setup: z.boolean().optional(),
});
export type MachineSetupToggleInput = z.infer<typeof MachineSetupToggleSchema>;

export const ProductionLogQuerySchema = z.object({
  machineId: z.string().min(1).optional(),
  shiftId: z.string().min(1).optional(),
  date: IsoDateStringSchema.optional(),
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
  logType: LogTypeSchema.optional(),
});
export type ProductionLogQuery = z.infer<typeof ProductionLogQuerySchema>;

export const ProductionLogDtoSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  jobNumberSnapshot: z.string(),
  operatorId: z.string().nullable(),
  machineId: z.string(),
  shiftId: z.string(),
  operationId: z.string().nullable(),
  shiftDate: IsoDateStringSchema,
  hourBucket: z.number().int().min(0).max(7),
  goodParts: z.number().int().nonnegative(),
  scrapParts: z.number().int().nonnegative(),
  scrapReason: z.string().nullable(),
  startTime: z.string(),
  endTime: z.string().nullable(),
  downtimeMinutes: z.number().int().nonnegative(),
  downtimeReason: z.string().nullable(),
  logType: LogTypeSchema,
  notes: z.string().nullable(),
});
export type ProductionLogDto = z.infer<typeof ProductionLogDtoSchema>;
