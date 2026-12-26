import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FACTORY_TIMEZONE,
  ShiftValidationError,
  resolveActiveShift,
  resolveHourBucket,
  resolveShiftDateForShift,
  validateShiftDuration,
  type ShiftWindowInput,
} from '../shifts';

const SHIFT_A: ShiftWindowInput = {
  id: 'shift-a',
  name: 'Shift A',
  startTime: '06:00',
  endTime: '14:00',
  status: 'active',
};

const SHIFT_B: ShiftWindowInput = {
  id: 'shift-b',
  name: 'Shift B',
  startTime: '14:00',
  endTime: '22:00',
  status: 'active',
};

const NIGHT_SHIFT: ShiftWindowInput = {
  id: 'shift-night',
  name: 'Night Shift',
  startTime: '22:00',
  endTime: '06:00',
  status: 'active',
};

const ALL_SHIFTS = [SHIFT_A, SHIFT_B, NIGHT_SHIFT];

describe('shifts & factory timezone utilities', () => {
  describe('resolveActiveShift tie-break', () => {
    it('gives Shift B (14:00-22:00) precedence at 21:45 IST over Night Shift early grace', () => {
      const result = resolveActiveShift(
        '2026-12-06T21:45:00+05:30',
        ALL_SHIFTS,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(result).not.toBeNull();
      expect(result?.shift.id).toBe('shift-b');
      expect(result?.matchType).toBe('nominal');
      expect(result?.shiftDate).toBe('2026-12-06');
    });

    it('switches to Night Shift nominally at 22:00 IST and keeps previous shiftDate at 02:15 IST', () => {
      const atStart = resolveActiveShift(
        '2026-12-06T22:00:00+05:30',
        ALL_SHIFTS,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(atStart?.shift.id).toBe('shift-night');
      expect(atStart?.matchType).toBe('nominal');
      expect(atStart?.shiftDate).toBe('2026-12-06');

      const afterMidnight = resolveActiveShift(
        '2026-12-07T02:15:00+05:30',
        ALL_SHIFTS,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(afterMidnight?.shift.id).toBe('shift-night');
      expect(afterMidnight?.matchType).toBe('nominal');
      expect(afterMidnight?.shiftDate).toBe('2026-12-06');
    });

    it('falls back to 30-min early grace only when no nominal shift matches', () => {
      const onlyAAndNight = [SHIFT_A, NIGHT_SHIFT];
      const result = resolveActiveShift(
        '2026-12-06T21:50:00+05:30',
        onlyAAndNight,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(result?.shift.id).toBe('shift-night');
      expect(result?.matchType).toBe('grace');
      expect(result?.shiftDate).toBe('2026-12-06');
    });
  });

  describe('resolveShiftDateForShift (overnight Night Shift 22:00-06:00)', () => {
    it('maps 21:50 IST early clock-in grace to TODAY', () => {
      const shiftDate = resolveShiftDateForShift(
        '2026-12-06T21:50:00+05:30',
        NIGHT_SHIFT,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(shiftDate).toBe('2026-12-06');
    });

    it('maps 02:15 IST overnight timestamp to YESTERDAY', () => {
      const shiftDate = resolveShiftDateForShift(
        '2026-12-07T02:15:00+05:30',
        NIGHT_SHIFT,
        DEFAULT_FACTORY_TIMEZONE,
      );
      expect(shiftDate).toBe('2026-12-06');
    });

    it('maps 06:15 IST late grace timestamp to YESTERDAY and returns null outside window', () => {
      expect(
        resolveShiftDateForShift(
          '2026-12-07T06:15:00+05:30',
          NIGHT_SHIFT,
          DEFAULT_FACTORY_TIMEZONE,
        ),
      ).toBe('2026-12-06');

      expect(
        resolveShiftDateForShift(
          '2026-12-06T12:00:00+05:30',
          NIGHT_SHIFT,
          DEFAULT_FACTORY_TIMEZONE,
        ),
      ).toBeNull();
    });
  });

  describe('resolveHourBucket', () => {
    it('returns buckets 0..7 for valid hours within Shift A and Night Shift', () => {
      expect(
        resolveHourBucket('2026-12-06T06:05:00+05:30', SHIFT_A, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(0);
      expect(
        resolveHourBucket('2026-12-06T13:59:00+05:30', SHIFT_A, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(7);

      expect(
        resolveHourBucket('2026-12-06T22:10:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(0);
      expect(
        resolveHourBucket('2026-12-07T00:15:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(2);
      expect(
        resolveHourBucket('2026-12-07T02:15:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(4);
      expect(
        resolveHourBucket('2026-12-07T05:59:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE),
      ).toBe(7);
    });

    it('rejects any computed hourBucket > 7 with INVALID_SHIFT_HOUR_BUCKET', () => {
      expect(() =>
        resolveHourBucket('2026-12-06T14:00:00+05:30', SHIFT_A, DEFAULT_FACTORY_TIMEZONE),
      ).toThrowError(/INVALID_SHIFT_HOUR_BUCKET/);

      try {
        resolveHourBucket('2026-12-06T21:50:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE);
        expect.fail('Expected INVALID_SHIFT_HOUR_BUCKET error');
      } catch (error) {
        expect(error).toBeInstanceOf(ShiftValidationError);
        expect((error as ShiftValidationError).code).toBe('INVALID_SHIFT_HOUR_BUCKET');
        expect((error as ShiftValidationError).statusCode).toBe(400);
      }

      expect(() =>
        resolveHourBucket('2026-12-07T06:00:00+05:30', NIGHT_SHIFT, DEFAULT_FACTORY_TIMEZONE),
      ).toThrowError(/INVALID_SHIFT_HOUR_BUCKET/);
    });
  });

  describe('validateShiftDuration', () => {
    it('accepts 22:00-06:00 (480 min) and standard 8h shifts', () => {
      expect(validateShiftDuration('22:00', '06:00')).toEqual({
        valid: true,
        durationMinutes: 480,
      });
      expect(validateShiftDuration('06:00', '14:00')).toEqual({
        valid: true,
        durationMinutes: 480,
      });
    });

    it('rejects 06:00-15:00 (540 min) and 0-minute shifts', () => {
      const tooLong = validateShiftDuration('06:00', '15:00');
      expect(tooLong.valid).toBe(false);
      expect(tooLong.durationMinutes).toBe(540);
      expect(tooLong.code).toBe('INVALID_SHIFT_DURATION');

      const zeroDuration = validateShiftDuration('06:00', '06:00');
      expect(zeroDuration.valid).toBe(false);
      expect(zeroDuration.durationMinutes).toBe(0);
      expect(zeroDuration.code).toBe('INVALID_SHIFT_DURATION');
    });
  });
});
