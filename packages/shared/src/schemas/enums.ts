import { z } from 'zod';

export const UserRoleSchema = z.enum(['admin', 'lead', 'operator']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum(['active', 'inactive']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const OtpPurposeSchema = z.enum(['register', 'reset_password']);
export type OtpPurpose = z.infer<typeof OtpPurposeSchema>;

export const JobStatusSchema = z.enum([
  'pending',
  'in_progress',
  'completed',
  'on_hold',
  'cancelled',
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const PrioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
export type Priority = z.infer<typeof PrioritySchema>;

export const MachineTypeSchema = z.enum([
  'lathe',
  'mill',
  'router',
  'grinder',
  'edm',
  'laser',
  'press_brake',
  'other',
]);
export type MachineType = z.infer<typeof MachineTypeSchema>;

export const OperationMachineTypeSchema = z.enum([
  'lathe',
  'mill',
  'router',
  'grinder',
  'edm',
  'laser',
  'press_brake',
  'manual',
  'other',
]);
export type OperationMachineType = z.infer<typeof OperationMachineTypeSchema>;

export const MachineStatusSchema = z.enum([
  'running',
  'idle',
  'maintenance',
  'offline',
  'setup',
]);
export type MachineStatus = z.infer<typeof MachineStatusSchema>;

export const OperationStatusSchema = z.enum([
  'pending',
  'in_progress',
  'completed',
  'skipped',
]);
export type OperationStatus = z.infer<typeof OperationStatusSchema>;

export const LogTypeSchema = z.enum([
  'production',
  'setup',
  'downtime',
  'inspection',
]);
export type LogType = z.infer<typeof LogTypeSchema>;

export const TimelineModeSchema = z.enum([
  'PRODUCTION',
  'SETUP LOGGING',
  'STANDBY',
]);
export type TimelineMode = z.infer<typeof TimelineModeSchema>;

export const MeasurementUnitSchema = z.enum(['MM', 'IN']);
export type MeasurementUnit = z.infer<typeof MeasurementUnitSchema>;

export const ToolCategorySchema = z.enum([
  'end_mill',
  'face_mill',
  'drill',
  'tap',
  'reamer',
  'insert',
  'boring_bar',
  'chamfer',
  'thread_mill',
  'probe',
  'fixture',
  'other',
]);
export type ToolCategory = z.infer<typeof ToolCategorySchema>;

export const ToolMaterialSchema = z.enum([
  'hss',
  'carbide',
  'cobalt',
  'ceramic',
  'diamond',
  'indexable',
]);
export type ToolMaterial = z.infer<typeof ToolMaterialSchema>;

export const ToolStatusSchema = z.enum([
  'available',
  'in_use',
  'worn',
  'broken',
  'sharpening',
]);
export type ToolStatus = z.infer<typeof ToolStatusSchema>;

export const ToolTypeStatusSchema = z.enum([
  'active',
  'standby',
  'maintenance',
]);
export type ToolTypeStatus = z.infer<typeof ToolTypeStatusSchema>;

export const ToolDirectionSchema = z.enum([
  'left_hand',
  'right_hand',
  'center',
]);
export type ToolDirection = z.infer<typeof ToolDirectionSchema>;

export const FastenerDriveTypeSchema = z.enum([
  'hex',
  'socket',
  'button',
  'torx',
]);
export type FastenerDriveType = z.infer<typeof FastenerDriveTypeSchema>;

export const FastenerCategorySchema = z.enum(['fastener', 'misc']);
export type FastenerCategory = z.infer<typeof FastenerCategorySchema>;

export const MaterialFormSchema = z.enum([
  'bar',
  'sheet',
  'plate',
  'tube',
  'block',
  'rod',
  'wire',
  'other',
]);
export type MaterialForm = z.infer<typeof MaterialFormSchema>;

export const MaterialUnitSchema = z.enum([
  'kg',
  'meter',
  'piece',
  'sheet',
  'liter',
]);
export type MaterialUnit = z.infer<typeof MaterialUnitSchema>;

export const EmployeeStatusSchema = z.enum([
  'on_site',
  'clocked_out',
  'absent',
]);
export type EmployeeStatus = z.infer<typeof EmployeeStatusSchema>;

export const ShiftStatusSchema = z.enum(['active', 'inactive']);
export type ShiftStatus = z.infer<typeof ShiftStatusSchema>;

export const AttendanceMethodSchema = z.enum(['pin', 'qr', 'supervisor']);
export type AttendanceMethod = z.infer<typeof AttendanceMethodSchema>;

export const AlertPrioritySchema = z.enum(['warning', 'critical', 'info']);
export type AlertPriority = z.infer<typeof AlertPrioritySchema>;

export const NoteCategorySchema = z.enum([
  'general',
  'certification',
  'incident',
  'performance_review',
]);
export type NoteCategory = z.infer<typeof NoteCategorySchema>;

export const SseEventTypeSchema = z.enum([
  'job.updated',
  'machine.updated',
  'timeline.updated',
  'alert.updated',
  'attendance.updated',
  'permissions.updated',
]);
export type SseEventType = z.infer<typeof SseEventTypeSchema>;

export const IsoDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date string');

export const ShiftTimeStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Expected HH:MM 24-hour time string');

export const PinCodeSchema = z
  .string()
  .regex(/^\d{4,6}$/, 'PIN must be 4 to 6 numeric digits');
