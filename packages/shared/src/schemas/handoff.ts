import { z } from 'zod';
import { IsoDateStringSchema } from './enums';

export const CreateHandoffNoteSchema = z.object({
  machineId: z.string().min(1).nullable().optional(),
  shiftId: z.string().min(1),
  shiftDate: IsoDateStringSchema,
  employeeId: z.string().min(1).nullable().optional(),
  note: z.string().trim().min(1).max(2000),
});
export type CreateHandoffNoteInput = z.infer<typeof CreateHandoffNoteSchema>;

export const HandoffNotesQuerySchema = z.object({
  machineId: z.string().min(1).optional(),
  shiftId: z.string().min(1).optional(),
  shiftDate: IsoDateStringSchema.optional(),
});
export type HandoffNotesQuery = z.infer<typeof HandoffNotesQuerySchema>;

export const HandoffNoteDtoSchema = z.object({
  id: z.string(),
  machineId: z.string().nullable(),
  shiftId: z.string(),
  shiftDate: IsoDateStringSchema,
  authorId: z.string(),
  authorName: z.string(),
  employeeId: z.string().nullable(),
  note: z.string(),
  createdAt: z.string(),
});
export type HandoffNoteDto = z.infer<typeof HandoffNoteDtoSchema>;
