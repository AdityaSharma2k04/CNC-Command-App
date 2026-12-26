import { z } from 'zod';
import { FeatureKeySchema } from '../permissions';
import {
  EmployeeStatusSchema,
  OtpPurposeSchema,
  PinCodeSchema,
  SseEventTypeSchema,
  UserRoleSchema,
  UserStatusSchema,
} from './enums';

export const LoginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RegisterRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  shiftId: z.string().trim().min(1).optional(),
  certification: z.string().trim().max(120).optional(),
  pin: PinCodeSchema.optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const VerifyOtpRequestSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
  purpose: OtpPurposeSchema.default('register'),
});
export type VerifyOtpRequest = z.infer<typeof VerifyOtpRequestSchema>;

export const ResendOtpRequestSchema = z.object({
  email: z.string().trim().email(),
  purpose: OtpPurposeSchema,
});
export type ResendOtpRequest = z.infer<typeof ResendOtpRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
  newPassword: z.string().min(8).max(128),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const LogoutRequestSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;

export const ActingEmployeeSwitchSchema = z.object({
  employeeCode: z.string().trim().min(1),
  pin: PinCodeSchema,
});
export type ActingEmployeeSwitchInput = z.infer<typeof ActingEmployeeSwitchSchema>;

export const AuthUserDtoSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  role: UserRoleSchema,
  status: UserStatusSchema,
  emailVerified: z.boolean(),
  employeeId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AuthUserDto = z.infer<typeof AuthUserDtoSchema>;

export const ActingEmployeeSummarySchema = z.object({
  id: z.string(),
  employeeCode: z.string(),
  fullName: z.string(),
  jobTitle: z.string(),
  shiftId: z.string().nullable(),
  status: EmployeeStatusSchema,
  assignedMachineId: z.string().nullable(),
});
export type ActingEmployeeSummary = z.infer<typeof ActingEmployeeSummarySchema>;

export const AuthTokensResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: AuthUserDtoSchema,
  actingEmployee: ActingEmployeeSummarySchema.nullable(),
});
export type AuthTokensResponse = z.infer<typeof AuthTokensResponseSchema>;

export const AuthMeResponseSchema = z.object({
  user: AuthUserDtoSchema,
  actingEmployee: ActingEmployeeSummarySchema.nullable(),
  permissions: z.record(FeatureKeySchema, z.boolean()),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export const SseTicketResponseSchema = z.object({
  ticket: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
export type SseTicketResponse = z.infer<typeof SseTicketResponseSchema>;

export const SseEventPayloadSchema = z.object({
  type: SseEventTypeSchema,
  id: z.string().optional(),
});
export type SseEventPayload = z.infer<typeof SseEventPayloadSchema>;
