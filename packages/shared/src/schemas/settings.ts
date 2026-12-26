import { z } from 'zod';
import { FeatureKeySchema } from '../permissions';
import { UserRoleSchema, UserStatusSchema } from './enums';

export function isValidIanaTimezone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const UpdateFactorySettingsSchema = z.object({
  factoryName: z.string().trim().min(1).max(120),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine(isValidIanaTimezone, 'Invalid IANA timezone identifier'),
});
export type UpdateFactorySettingsInput = z.infer<typeof UpdateFactorySettingsSchema>;

export const FactorySettingsDtoSchema = z.object({
  factoryName: z.string(),
  timezone: z.string(),
});
export type FactorySettingsDto = z.infer<typeof FactorySettingsDtoSchema>;

export const UpdatePermissionRowSchema = z.object({
  featureKey: FeatureKeySchema,
  lead: z.boolean(),
  operator: z.boolean(),
});
export type UpdatePermissionRowInput = z.infer<typeof UpdatePermissionRowSchema>;

export const UpdatePermissionsMatrixSchema = z.object({
  permissions: z.array(UpdatePermissionRowSchema).min(1),
});
export type UpdatePermissionsMatrixInput = z.infer<
  typeof UpdatePermissionsMatrixSchema
>;

export const AccessPermissionDtoSchema = z.object({
  id: z.string(),
  featureKey: FeatureKeySchema,
  label: z.string(),
  admin: z.literal(true),
  lead: z.boolean(),
  operator: z.boolean(),
});
export type AccessPermissionDto = z.infer<typeof AccessPermissionDtoSchema>;

export const AdminCreateUserSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(100),
  role: UserRoleSchema,
  status: UserStatusSchema.default('active'),
  employeeId: z.string().min(1).nullable().optional(),
});
export type AdminCreateUserInput = z.infer<typeof AdminCreateUserSchema>;

export const AdminUpdateUserRoleSchema = z.object({
  role: UserRoleSchema.optional(),
  status: UserStatusSchema.optional(),
  shiftId: z.string().min(1).nullable().optional(),
  employeeId: z.string().min(1).nullable().optional(),
});
export type AdminUpdateUserRoleInput = z.infer<typeof AdminUpdateUserRoleSchema>;
