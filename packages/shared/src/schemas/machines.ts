import { z } from 'zod';
import { MachineStatusSchema, MachineTypeSchema } from './enums';

export const CreateMachineSchema = z.object({
  machineCode: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  displayLabel: z.string().trim().max(80).nullable().optional(),
  model: z.string().trim().max(80).nullable().optional(),
  type: MachineTypeSchema,
  status: MachineStatusSchema.default('idle'),
  maxRpm: z.number().int().nonnegative().nullable().optional(),
  workArea: z.string().trim().max(80).nullable().optional(),
  axes: z.number().int().positive().max(12).nullable().optional(),
  controller: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().max(80).nullable().optional(),
  nextMaintenanceAt: z.string().datetime().nullable().optional(),
});
export type CreateMachineInput = z.infer<typeof CreateMachineSchema>;

export const UpdateMachineSchema = CreateMachineSchema.partial().extend({
  currentJobId: z.string().min(1).nullable().optional(),
  currentOperatorId: z.string().min(1).nullable().optional(),
  errorCode: z.string().trim().max(40).nullable().optional(),
  errorMessage: z.string().trim().max(240).nullable().optional(),
  faultAcknowledged: z.boolean().optional(),
});
export type UpdateMachineInput = z.infer<typeof UpdateMachineSchema>;

export const UpdateMachineStatusSchema = z.object({
  status: MachineStatusSchema,
});
export type UpdateMachineStatusInput = z.infer<typeof UpdateMachineStatusSchema>;

export const MachineFaultUpdateSchema = z.object({
  errorCode: z.string().trim().min(1).max(40).nullable(),
  errorMessage: z.string().trim().max(240).nullable().optional(),
  faultAcknowledged: z.boolean().optional(),
});
export type MachineFaultUpdateInput = z.infer<typeof MachineFaultUpdateSchema>;

export const MachineDtoSchema = z.object({
  id: z.string(),
  machineCode: z.string(),
  name: z.string(),
  displayLabel: z.string().nullable(),
  model: z.string().nullable(),
  type: MachineTypeSchema,
  status: MachineStatusSchema,
  maxRpm: z.number().int().nullable(),
  workArea: z.string().nullable(),
  axes: z.number().int().nullable(),
  controller: z.string().nullable(),
  location: z.string().nullable(),
  currentJobId: z.string().nullable(),
  currentOperatorId: z.string().nullable(),
  nextMaintenanceAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  faultAcknowledged: z.boolean(),
});
export type MachineDto = z.infer<typeof MachineDtoSchema>;

export const FleetSummaryDtoSchema = z.object({
  totalMachines: z.number().int().nonnegative(),
  runningCount: z.number().int().nonnegative(),
  idleCount: z.number().int().nonnegative(),
  setupCount: z.number().int().nonnegative(),
  maintenanceCount: z.number().int().nonnegative(),
  offlineCount: z.number().int().nonnegative(),
  activeFaultCount: z.number().int().nonnegative(),
  upcomingMaintenanceCount: z.number().int().nonnegative(),
});
export type FleetSummaryDto = z.infer<typeof FleetSummaryDtoSchema>;
