import { z } from 'zod';

export const FEATURE_KEYS = [
  'dashboard',
  'machine_monitor',
  'job_scheduler',
  'inventory',
  'attendance',
  'system_settings',
  'g_code',
  'production_log',
  'machine_management',
  'fleet_overview',
  'job_history',
  'new_job_creation',
  'staff_management',
  'add_new_employee',
  'notification_alerts',
  'edit_shift_configuration',
  'inventory_management',
  'add_new_tool_type',
  'fastener_management',
  'personnel_note',
  'tooling_management',
  'monthly_operational_report',
  'shift_comparative_analysis',
  'technical_drawing_viewer',
  'g_code_program_attachment',
  'biometric_facial_auth',
  'kinetic_production_timeline',
  'shift_handoff_log',
  'employee_access_directory',
  'operator_pin_access',
  'employee_shift_role_permissions',
  'picture_gallery',
] as const;

export const FeatureKeySchema = z.enum(FEATURE_KEYS);
export type FeatureKey = z.infer<typeof FeatureKeySchema>;

export const PermissionRoleSchema = z.enum(['admin', 'lead', 'operator']);
export type PermissionRole = z.infer<typeof PermissionRoleSchema>;

export interface PermissionMatrixEntry {
  readonly order: number;
  readonly featureKey: FeatureKey;
  readonly label: string;
  readonly admin: true;
  readonly lead: boolean;
  readonly operator: boolean;
}

export const DEFAULT_PERMISSION_MATRIX: readonly PermissionMatrixEntry[] = [
  {
    order: 1,
    featureKey: 'dashboard',
    label: 'Dashboard',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 2,
    featureKey: 'machine_monitor',
    label: 'Machine Monitor',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 3,
    featureKey: 'job_scheduler',
    label: 'Job Scheduler',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 4,
    featureKey: 'inventory',
    label: 'Inventory',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 5,
    featureKey: 'attendance',
    label: 'Attendance',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 6,
    featureKey: 'system_settings',
    label: 'System Settings',
    admin: true,
    lead: false,
    operator: false,
  },
  {
    order: 7,
    featureKey: 'g_code',
    label: 'G-Code',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 8,
    featureKey: 'production_log',
    label: 'Production Log',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 9,
    featureKey: 'machine_management',
    label: 'Machine Management',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 10,
    featureKey: 'fleet_overview',
    label: 'Fleet Overview',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 11,
    featureKey: 'job_history',
    label: 'Job History',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 12,
    featureKey: 'new_job_creation',
    label: 'New Job Creation',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 13,
    featureKey: 'staff_management',
    label: 'Staff Management',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 14,
    featureKey: 'add_new_employee',
    label: 'Add New Employee',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 15,
    featureKey: 'notification_alerts',
    label: 'Notification Alerts',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 16,
    featureKey: 'edit_shift_configuration',
    label: 'Edit Shift Configuration',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 17,
    featureKey: 'inventory_management',
    label: 'Inventory Management',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 18,
    featureKey: 'add_new_tool_type',
    label: 'Add New Tool Type',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 19,
    featureKey: 'fastener_management',
    label: 'Fastener Management',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 20,
    featureKey: 'personnel_note',
    label: 'Personnel Note',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 21,
    featureKey: 'tooling_management',
    label: 'Tooling Management',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 22,
    featureKey: 'monthly_operational_report',
    label: 'Monthly Operational Report',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 23,
    featureKey: 'shift_comparative_analysis',
    label: 'Shift Comparative Analysis',
    admin: true,
    lead: false,
    operator: false,
  },
  {
    order: 24,
    featureKey: 'technical_drawing_viewer',
    label: 'Technical Drawing Viewer',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 25,
    featureKey: 'g_code_program_attachment',
    label: 'G-Code Program Attachment',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 26,
    featureKey: 'biometric_facial_auth',
    label: 'QR & Kiosk Auth Admin',
    admin: true,
    lead: false,
    operator: false,
  },
  {
    order: 27,
    featureKey: 'kinetic_production_timeline',
    label: 'Kinetic Production Timeline',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 28,
    featureKey: 'shift_handoff_log',
    label: 'Shift Handoff Log',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 29,
    featureKey: 'employee_access_directory',
    label: 'Employee Access / Staff Directory',
    admin: true,
    lead: true,
    operator: false,
  },
  {
    order: 30,
    featureKey: 'operator_pin_access',
    label: 'Operator PIN & Credential Access',
    admin: true,
    lead: true,
    operator: true,
  },
  {
    order: 31,
    featureKey: 'employee_shift_role_permissions',
    label: 'Employee Shift & Role Permissions',
    admin: true,
    lead: false,
    operator: false,
  },
  {
    order: 32,
    featureKey: 'picture_gallery',
    label: 'Picture Gallery',
    admin: true,
    lead: true,
    operator: true,
  },
] as const;

export type PermissionMap = Record<FeatureKey, boolean>;

export function isValidFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value);
}

export function getDefaultPermissionsForRole(role: PermissionRole): PermissionMap {
  const map = {} as PermissionMap;
  for (const row of DEFAULT_PERMISSION_MATRIX) {
    map[row.featureKey] = role === 'admin' ? true : row[role];
  }
  return map;
}
