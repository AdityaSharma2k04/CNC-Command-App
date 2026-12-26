import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERMISSION_MATRIX,
  FEATURE_KEYS,
  getDefaultPermissionsForRole,
} from '../permissions';
import {
  ClockRequestSchema,
  CreateShiftSchema,
  SaveTimelineRowSchema,
  UpdateFactorySettingsSchema,
} from '../schemas';

describe('permissions & schemas', () => {
  it('defines all 32 RBAC permission rows including picture_gallery', () => {
    expect(FEATURE_KEYS).toHaveLength(32);
    expect(DEFAULT_PERMISSION_MATRIX).toHaveLength(32);
    expect(DEFAULT_PERMISSION_MATRIX[31].featureKey).toBe('picture_gallery');
    expect(DEFAULT_PERMISSION_MATRIX.every((row) => row.admin === true)).toBe(true);

    const adminPerms = getDefaultPermissionsForRole('admin');
    const leadPerms = getDefaultPermissionsForRole('lead');
    const operatorPerms = getDefaultPermissionsForRole('operator');

    expect(Object.values(adminPerms).every(Boolean)).toBe(true);
    expect(leadPerms.system_settings).toBe(false);
    expect(leadPerms.shift_comparative_analysis).toBe(false);
    expect(leadPerms.biometric_facial_auth).toBe(false);
    expect(leadPerms.employee_shift_role_permissions).toBe(false);
    expect(leadPerms.job_scheduler).toBe(true);

    expect(operatorPerms.dashboard).toBe(true);
    expect(operatorPerms.picture_gallery).toBe(true);
    expect(operatorPerms.shift_handoff_log).toBe(true);
    expect(operatorPerms.inventory).toBe(false);
    expect(operatorPerms.job_scheduler).toBe(false);
  });

  it('validates shift duration inside CreateShiftSchema', () => {
    expect(
      CreateShiftSchema.safeParse({
        name: 'Night Shift',
        startTime: '22:00',
        endTime: '06:00',
      }).success,
    ).toBe(true);

    const invalid = CreateShiftSchema.safeParse({
      name: 'Overlong Shift',
      startTime: '06:00',
      endTime: '15:00',
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues[0].message).toContain('INVALID_SHIFT_DURATION');
    }
  });

  it('enforces hourBucket 0..7 in SaveTimelineRowSchema and valid timezones in settings', () => {
    const badRow = SaveTimelineRowSchema.safeParse({
      machineId: 'm1',
      shiftId: 's1',
      shiftDate: '2026-12-06',
      mode: 'PRODUCTION',
      entries: [{ hourBucket: 8, goodParts: 5 }],
    });
    expect(badRow.success).toBe(false);

    expect(
      UpdateFactorySettingsSchema.safeParse({
        factoryName: 'CNC Command Workshop',
        timezone: 'Asia/Kolkata',
      }).success,
    ).toBe(true);

    expect(
      UpdateFactorySettingsSchema.safeParse({
        factoryName: 'CNC Command Workshop',
        timezone: 'Invalid/Timezone',
      }).success,
    ).toBe(false);

    expect(
      ClockRequestSchema.safeParse({
        method: 'pin',
        employeeCode: 'OP-4201',
        pin: '1234',
      }).success,
    ).toBe(true);
  });
});
