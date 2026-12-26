import { z } from 'zod';
import { validateShiftDuration } from '../shifts';
import {
  EmployeeStatusSchema,
  IsoDateStringSchema,
  PinCodeSchema,
  ShiftStatusSchema,
  ShiftTimeStringSchema,
} from './enums';

export const CreateShiftSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
    startTime: ShiftTimeStringSchema,
    endTime: ShiftTimeStringSchema,
    status: ShiftStatusSchema.default('active'),
  })
  .superRefine((val, ctx) => {
    const check = validateShiftDuration(val.startTime, val.endTime);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${check.code ?? 'INVALID_SHIFT_DURATION'}: ${check.error ?? 'Invalid shift duration'}`,
        path: ['endTime'],
      });
    }
  });
export type CreateShiftInput = z.infer<typeof CreateShiftSchema>;

export const UpdateShiftSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    startTime: ShiftTimeStringSchema.optional(),
    endTime: ShiftTimeStringSchema.optional(),
    status: ShiftStatusSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.startTime !== undefined && val.endTime !== undefined) {
      const check = validateShiftDuration(val.startTime, val.endTime);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${check.code ?? 'INVALID_SHIFT_DURATION'}: ${check.error ?? 'Invalid shift duration'}`,
          path: ['endTime'],
        });
      }
    }
  });
export type UpdateShiftInput = z.infer<typeof UpdateShiftSchema>;

export const ShiftDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  startTime: ShiftTimeStringSchema,
  endTime: ShiftTimeStringSchema,
  status: ShiftStatusSchema,
});
export type ShiftDto = z.infer<typeof ShiftDtoSchema>;

export const AssignShiftEmployeeSchema = z.object({
  shiftId: z.string().min(1),
  employeeId: z.string().min(1),
  machineId: z.string().min(1).nullable().optional(),
});
export type AssignShiftEmployeeInput = z.infer<typeof AssignShiftEmployeeSchema>;

export const CreateEmployeeSchema = z.object({
  employeeCode: z.string().trim().min(1).max(32),
  fullName: z.string().trim().min(1).max(120),
  jobTitle: z.string().trim().min(1).max(120),
  shiftId: z.string().min(1).nullable().optional(),
  certification: z.string().trim().max(160).nullable().optional(),
  hourlyRate: z.number().nonnegative().nullable().optional(),
  overtimeRate: z.number().nonnegative().nullable().optional(),
  assignedMachineId: z.string().min(1).nullable().optional(),
  pin: PinCodeSchema.optional(),
});
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeSchema>;

export const UpdateEmployeeSchema = CreateEmployeeSchema.partial().extend({
  status: EmployeeStatusSchema.optional(),
});
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeSchema>;

export const ResetEmployeePinSchema = z.object({
  pin: PinCodeSchema,
});
export type ResetEmployeePinInput = z.infer<typeof ResetEmployeePinSchema>;

export const EmployeeRosterItemSchema = z.object({
  id: z.string(),
  employeeCode: z.string(),
  fullName: z.string(),
  shiftId: z.string().nullable(),
  status: EmployeeStatusSchema,
});
export type EmployeeRosterItem = z.infer<typeof EmployeeRosterItemSchema>;

export const EmployeeDtoSchema = z.object({
  id: z.string(),
  employeeCode: z.string(),
  fullName: z.string(),
  jobTitle: z.string(),
  shiftId: z.string().nullable(),
  certification: z.string().nullable(),
  hourlyRate: z.number().nullable(),
  overtimeRate: z.number().nullable(),
  status: EmployeeStatusSchema,
  assignedMachineId: z.string().nullable(),
  clockInTime: z.string().nullable(),
  photoPath: z.string().nullable(),
  resolvedPhotoUrl: z.string().nullable().optional(),
  qrToken: z.string(),
});
export type EmployeeDto = z.infer<typeof EmployeeDtoSchema>;

export const ClockActionSchema = z.enum(['in', 'out', 'toggle']);
export type ClockAction = z.infer<typeof ClockActionSchema>;

export const ClockByPinSchema = z.object({
  method: z.literal('pin'),
  employeeCode: z.string().trim().min(1),
  pin: PinCodeSchema,
  action: ClockActionSchema.default('toggle'),
  notes: z.string().trim().max(500).optional(),
});

export const ClockByQrSchema = z.object({
  method: z.literal('qr'),
  qrToken: z.string().trim().min(1),
  action: ClockActionSchema.default('toggle'),
  notes: z.string().trim().max(500).optional(),
});

export const ClockBySupervisorSchema = z.object({
  method: z.literal('supervisor'),
  employeeId: z.string().min(1),
  action: ClockActionSchema.default('toggle'),
  shiftId: z.string().min(1).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const ClockRequestSchema = z.discriminatedUnion('method', [
  ClockByPinSchema,
  ClockByQrSchema,
  ClockBySupervisorSchema,
]);
export type ClockRequestInput = z.infer<typeof ClockRequestSchema>;

export const AttendanceHistoryQuerySchema = z.object({
  shiftId: z.string().min(1).optional(),
  employeeId: z.string().min(1).optional(),
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type AttendanceHistoryQuery = z.infer<typeof AttendanceHistoryQuerySchema>;
