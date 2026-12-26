import { z } from 'zod';
import { AlertPrioritySchema, NoteCategorySchema } from './enums';

export const AlertsQuerySchema = z.object({
  priority: AlertPrioritySchema.optional(),
  includeDismissed: z.coerce.boolean().default(false),
});
export type AlertsQuery = z.infer<typeof AlertsQuerySchema>;

export const AcknowledgeAlertSchema = z.object({
  acknowledged: z.boolean().default(true),
});
export type AcknowledgeAlertInput = z.infer<typeof AcknowledgeAlertSchema>;

export const AssignAlertTechnicianSchema = z.object({
  technicianId: z.string().min(1).nullable(),
});
export type AssignAlertTechnicianInput = z.infer<typeof AssignAlertTechnicianSchema>;

export const AlertMessageDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  priority: AlertPrioritySchema,
  machineId: z.string().nullable(),
  refId: z.string().nullable(),
  lastMaintenance: z.string().nullable(),
  isRead: z.boolean(),
  acknowledged: z.boolean(),
  dismissed: z.boolean(),
  assignedTechnicianId: z.string().nullable(),
});
export type AlertMessageDto = z.infer<typeof AlertMessageDtoSchema>;

export const CreatePersonnelNoteSchema = z.object({
  employeeId: z.string().min(1),
  category: NoteCategorySchema.default('general'),
  note: z.string().trim().min(1).max(2000),
});
export type CreatePersonnelNoteInput = z.infer<typeof CreatePersonnelNoteSchema>;

export const PersonnelNotesQuerySchema = z.object({
  employeeId: z.string().min(1).optional(),
  category: NoteCategorySchema.optional(),
});
export type PersonnelNotesQuery = z.infer<typeof PersonnelNotesQuerySchema>;

export const PersonnelNoteDtoSchema = z.object({
  id: z.string(),
  employeeId: z.string(),
  category: NoteCategorySchema,
  note: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  createdAt: z.string().optional(),
});
export type PersonnelNoteDto = z.infer<typeof PersonnelNoteDtoSchema>;
