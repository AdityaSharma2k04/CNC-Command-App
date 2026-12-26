export const DEFAULT_FACTORY_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_SHIFT_GRACE_MINUTES = 30;
export const MAX_SHIFT_DURATION_MINUTES = 480;
export const MINUTES_PER_DAY = 1440;

const HH_MM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type ShiftErrorCode =
  | 'INVALID_SHIFT_DURATION'
  | 'INVALID_SHIFT_HOUR_BUCKET'
  | 'INVALID_SHIFT_TIME_FORMAT'
  | 'INVALID_TIMESTAMP';

export class ShiftValidationError extends Error {
  public readonly code: ShiftErrorCode;
  public readonly statusCode: number;

  constructor(code: ShiftErrorCode, message: string, statusCode = 400) {
    super(`${code}: ${message}`);
    this.name = 'ShiftValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ShiftWindowInput {
  id?: string;
  name?: string;
  startTime: string;
  endTime: string;
  status?: 'active' | 'inactive';
}

export interface ShiftDurationValidationResult {
  valid: boolean;
  durationMinutes: number;
  code?: 'INVALID_SHIFT_DURATION' | 'INVALID_SHIFT_TIME_FORMAT';
  error?: string;
}

export interface LocalDateTimeParts {
  localDate: string;
  year: number;
  month: number;
  day: number;
  localHour: number;
  localMinute: number;
  localSecond: number;
  localMinutes: number;
}

export interface ActiveShiftResolution<T extends ShiftWindowInput = ShiftWindowInput> {
  shift: T;
  shiftDate: string;
  matchType: 'nominal' | 'grace';
  localDate: string;
  localMinutes: number;
}

export interface ShiftHourHeader {
  bucket: number;
  code: string;
  hourLabel: string;
}

/**
 * Parses an "HH:MM" 24-hour time string into minutes since midnight (0..1439).
 */
export function parseTimeMinutes(time: string): number {
  const match = HH_MM_PATTERN.exec(time.trim());
  if (!match) {
    throw new ShiftValidationError(
      'INVALID_SHIFT_TIME_FORMAT',
      `Invalid HH:MM time format: "${time}"`,
    );
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

/**
 * Computes shift duration in minutes, handling overnight midnight wrap.
 */
export function computeShiftDurationMinutes(startTime: string, endTime: string): number {
  const startMinutes = parseTimeMinutes(startTime);
  const endMinutes = parseTimeMinutes(endTime);
  if (endMinutes === startMinutes) {
    return 0;
  }
  if (endMinutes > startMinutes) {
    return endMinutes - startMinutes;
  }
  return MINUTES_PER_DAY - startMinutes + endMinutes;
}

/**
 * Validates that a shift duration (handling overnight wrap) is between 1 and 480 minutes inclusive.
 */
export function validateShiftDuration(
  startTime: string,
  endTime: string,
): ShiftDurationValidationResult {
  if (!HH_MM_PATTERN.test(startTime.trim()) || !HH_MM_PATTERN.test(endTime.trim())) {
    return {
      valid: false,
      durationMinutes: 0,
      code: 'INVALID_SHIFT_TIME_FORMAT',
      error: 'Shift startTime and endTime must be valid HH:MM 24-hour times.',
    };
  }

  const durationMinutes = computeShiftDurationMinutes(startTime, endTime);
  if (durationMinutes <= 0 || durationMinutes > MAX_SHIFT_DURATION_MINUTES) {
    return {
      valid: false,
      durationMinutes,
      code: 'INVALID_SHIFT_DURATION',
      error: `Shift duration (${durationMinutes} min) must be > 0 and <= ${MAX_SHIFT_DURATION_MINUTES} minutes.`,
    };
  }

  return {
    valid: true,
    durationMinutes,
  };
}

/**
 * Asserts shift duration is valid and throws ShiftValidationError('INVALID_SHIFT_DURATION') otherwise.
 */
export function assertValidShiftDuration(startTime: string, endTime: string): number {
  const result = validateShiftDuration(startTime, endTime);
  if (!result.valid) {
    throw new ShiftValidationError(
      result.code ?? 'INVALID_SHIFT_DURATION',
      result.error ?? 'Invalid shift duration',
    );
  }
  return result.durationMinutes;
}

function toValidDate(timestamp: Date | string | number): Date {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    throw new ShiftValidationError(
      'INVALID_TIMESTAMP',
      `Invalid timestamp provided: ${String(timestamp)}`,
    );
  }
  return date;
}

/**
 * Converts a timestamp into local calendar date and time parts in the specified IANA timezone.
 */
export function getLocalDateTimeParts(
  timestamp: Date | string | number,
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
): LocalDateTimeParts {
  const date = toValidDate(timestamp);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = part.value;
    }
  }

  const year = Number(lookup.year);
  const month = Number(lookup.month);
  const day = Number(lookup.day);
  const localHour = Number(lookup.hour) % 24;
  const localMinute = Number(lookup.minute);
  const localSecond = Number(lookup.second);

  const localDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    localDate,
    year,
    month,
    day,
    localHour,
    localMinute,
    localSecond,
    localMinutes: localHour * 60 + localMinute,
  };
}

/**
 * Adds or subtracts whole calendar days on an ISO "YYYY-MM-DD" date string safely in UTC.
 */
export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(utc.getUTCFullYear()).padStart(4, '0');
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function matchNominalShiftDate(
  localDate: string,
  localMinutes: number,
  startMinutes: number,
  endMinutes: number,
): string | null {
  if (endMinutes > startMinutes) {
    if (localMinutes >= startMinutes && localMinutes < endMinutes) {
      return localDate;
    }
    return null;
  }

  // Overnight shift (endMinutes < startMinutes)
  if (localMinutes >= startMinutes) {
    return localDate;
  }
  if (localMinutes < endMinutes) {
    return addDaysToIsoDate(localDate, -1);
  }
  return null;
}

interface GraceMatch {
  shiftDate: string;
  phase: 'early' | 'late';
  distanceMinutes: number;
}

function matchGraceShiftDate(
  localDate: string,
  localMinutes: number,
  startMinutes: number,
  endMinutes: number,
  graceMinutes: number,
): GraceMatch | null {
  if (graceMinutes <= 0) {
    return null;
  }

  if (endMinutes > startMinutes) {
    const earlyStart = startMinutes - graceMinutes;
    if (earlyStart >= 0) {
      if (localMinutes >= earlyStart && localMinutes < startMinutes) {
        return {
          shiftDate: localDate,
          phase: 'early',
          distanceMinutes: startMinutes - localMinutes,
        };
      }
    } else {
      // Early grace wraps into the end of the previous calendar day
      if (localMinutes < startMinutes) {
        return {
          shiftDate: localDate,
          phase: 'early',
          distanceMinutes: startMinutes - localMinutes,
        };
      }
      if (localMinutes >= MINUTES_PER_DAY + earlyStart) {
        return {
          shiftDate: addDaysToIsoDate(localDate, 1),
          phase: 'early',
          distanceMinutes: MINUTES_PER_DAY - localMinutes + startMinutes,
        };
      }
    }

    const lateEnd = endMinutes + graceMinutes;
    if (lateEnd < MINUTES_PER_DAY) {
      if (localMinutes >= endMinutes && localMinutes <= lateEnd) {
        return {
          shiftDate: localDate,
          phase: 'late',
          distanceMinutes: localMinutes - endMinutes,
        };
      }
    } else {
      // Late grace wraps into the start of the next calendar day
      if (localMinutes >= endMinutes) {
        return {
          shiftDate: localDate,
          phase: 'late',
          distanceMinutes: localMinutes - endMinutes,
        };
      }
      if (localMinutes <= lateEnd - MINUTES_PER_DAY) {
        return {
          shiftDate: addDaysToIsoDate(localDate, -1),
          phase: 'late',
          distanceMinutes: MINUTES_PER_DAY - endMinutes + localMinutes,
        };
      }
    }

    return null;
  }

  // Overnight shift (endMinutes < startMinutes)
  const earlyStart = startMinutes - graceMinutes;
  if (localMinutes >= earlyStart && localMinutes < startMinutes) {
    return {
      shiftDate: localDate,
      phase: 'early',
      distanceMinutes: startMinutes - localMinutes,
    };
  }

  const lateEnd = endMinutes + graceMinutes;
  if (localMinutes >= endMinutes && localMinutes <= lateEnd) {
    return {
      shiftDate: addDaysToIsoDate(localDate, -1),
      phase: 'late',
      distanceMinutes: localMinutes - endMinutes,
    };
  }

  return null;
}

/**
 * Resolves the shiftDate ("YYYY-MM-DD") for a given shift and timestamp in the factory timezone.
 * Handles overnight shifts (e.g. 22:00-06:00) with 30-min early/late grace so 21:50 maps to TODAY
 * and 02:15 maps to YESTERDAY. Returns null if the timestamp falls outside the shift's window.
 */
export function resolveShiftDateForShift(
  timestamp: Date | string | number,
  shift: ShiftWindowInput,
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
  graceMinutes: number = DEFAULT_SHIFT_GRACE_MINUTES,
): string | null {
  assertValidShiftDuration(shift.startTime, shift.endTime);
  const startMinutes = parseTimeMinutes(shift.startTime);
  const endMinutes = parseTimeMinutes(shift.endTime);
  const { localDate, localMinutes } = getLocalDateTimeParts(timestamp, timezone);

  const nominal = matchNominalShiftDate(localDate, localMinutes, startMinutes, endMinutes);
  if (nominal !== null) {
    return nominal;
  }

  const grace = matchGraceShiftDate(
    localDate,
    localMinutes,
    startMinutes,
    endMinutes,
    graceMinutes,
  );
  return grace ? grace.shiftDate : null;
}

/**
 * Resolves the active shift for a timestamp.
 * Nominal shift window (start <= t < end, handling midnight wrap) ALWAYS wins.
 * Only if NO shift matches nominally does the 30-minute early/late grace window apply.
 */
export function resolveActiveShift<T extends ShiftWindowInput>(
  timestamp: Date | string | number,
  shifts: readonly T[],
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
  graceMinutes: number = DEFAULT_SHIFT_GRACE_MINUTES,
): ActiveShiftResolution<T> | null {
  const activeShifts = shifts.filter((s) => s.status !== 'inactive');
  if (activeShifts.length === 0) {
    return null;
  }

  const { localDate, localMinutes } = getLocalDateTimeParts(timestamp, timezone);

  // Pass 1: Nominal shift window check (ALWAYS wins over grace windows)
  for (const shift of activeShifts) {
    assertValidShiftDuration(shift.startTime, shift.endTime);
    const startMinutes = parseTimeMinutes(shift.startTime);
    const endMinutes = parseTimeMinutes(shift.endTime);
    const nominalShiftDate = matchNominalShiftDate(
      localDate,
      localMinutes,
      startMinutes,
      endMinutes,
    );
    if (nominalShiftDate !== null) {
      return {
        shift,
        shiftDate: nominalShiftDate,
        matchType: 'nominal',
        localDate,
        localMinutes,
      };
    }
  }

  // Pass 2: 30-minute early/late grace window (only when NO nominal shift matched)
  let bestGrace: { shift: T; match: GraceMatch } | null = null;
  for (const shift of activeShifts) {
    const startMinutes = parseTimeMinutes(shift.startTime);
    const endMinutes = parseTimeMinutes(shift.endTime);
    const graceMatch = matchGraceShiftDate(
      localDate,
      localMinutes,
      startMinutes,
      endMinutes,
      graceMinutes,
    );
    if (!graceMatch) {
      continue;
    }

    if (
      !bestGrace ||
      graceMatch.distanceMinutes < bestGrace.match.distanceMinutes ||
      (graceMatch.distanceMinutes === bestGrace.match.distanceMinutes &&
        graceMatch.phase === 'early' &&
        bestGrace.match.phase === 'late')
    ) {
      bestGrace = { shift, match: graceMatch };
    }
  }

  if (!bestGrace) {
    return null;
  }

  return {
    shift: bestGrace.shift,
    shiftDate: bestGrace.match.shiftDate,
    matchType: 'grace',
    localDate,
    localMinutes,
  };
}

/**
 * Validates that an integer hourBucket is within 0..7 (H1..H8).
 */
export function validateHourBucket(hourBucket: number): number {
  if (!Number.isInteger(hourBucket) || hourBucket < 0 || hourBucket > 7) {
    throw new ShiftValidationError(
      'INVALID_SHIFT_HOUR_BUCKET',
      `Hour bucket ${hourBucket} is out of valid range 0..7 (H1..H8).`,
    );
  }
  return hourBucket;
}

/**
 * Computes (localHour - startHour + 24) % 24 and strictly enforces 0 <= bucket <= 7.
 * Throws ShiftValidationError('INVALID_SHIFT_HOUR_BUCKET') when bucket < 0 or > 7.
 */
export function resolveHourBucket(
  timestamp: Date | string | number,
  shift: ShiftWindowInput,
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
): number {
  assertValidShiftDuration(shift.startTime, shift.endTime);
  const startMinutes = parseTimeMinutes(shift.startTime);
  const startHour = Math.floor(startMinutes / 60);
  const { localHour } = getLocalDateTimeParts(timestamp, timezone);

  const hourBucket = (localHour - startHour + 24) % 24;
  return validateHourBucket(hourBucket);
}

/**
 * Generates H1..H8 column headers starting from a shift's startTime.
 */
export function getShiftHourHeaders(startTime: string): ShiftHourHeader[] {
  const startMinutes = parseTimeMinutes(startTime);
  const startHour = Math.floor(startMinutes / 60);
  const startMin = startMinutes % 60;
  const minSuffix = String(startMin).padStart(2, '0');

  const headers: ShiftHourHeader[] = [];
  for (let bucket = 0; bucket < 8; bucket += 1) {
    const hour = (startHour + bucket) % 24;
    headers.push({
      bucket,
      code: `H${bucket + 1}`,
      hourLabel: `${String(hour).padStart(2, '0')}:${minSuffix}`,
    });
  }
  return headers;
}
