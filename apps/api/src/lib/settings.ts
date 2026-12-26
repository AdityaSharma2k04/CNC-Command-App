import {
  DEFAULT_FACTORY_TIMEZONE,
  addDaysToIsoDate,
  getLocalDateTimeParts,
  parseTimeMinutes,
  resolveActiveShift,
  type ActiveShiftResolution,
} from '@cnc/shared';
import { prisma } from './db.js';
import type { Shift } from '../generated/prisma/client.js';

export async function getFactorySettings(): Promise<{
  factoryName: string;
  timezone: string;
}> {
  const rows = await prisma.appSetting.findMany({
    where: { key: { in: ['factoryName', 'timezone'] } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    factoryName: map.get('factoryName') ?? 'CNC Command Workshop',
    timezone: map.get('timezone') ?? DEFAULT_FACTORY_TIMEZONE,
  };
}

export async function getFactoryTimezone(): Promise<string> {
  const row = await prisma.appSetting.findUnique({
    where: { key: 'timezone' },
  });
  return row?.value || DEFAULT_FACTORY_TIMEZONE;
}

export async function getTodayIsoDate(timezone?: string): Promise<string> {
  const tz = timezone ?? (await getFactoryTimezone());
  return getLocalDateTimeParts(new Date(), tz).localDate;
}

export async function resolveCurrentActiveShift(
  timestamp: Date = new Date(),
  timezone?: string,
): Promise<ActiveShiftResolution<Shift> | null> {
  const tz = timezone ?? (await getFactoryTimezone());
  const shifts = await prisma.shift.findMany({
    where: { status: 'active' },
    orderBy: { startTime: 'asc' },
  });
  return resolveActiveShift(timestamp, shifts, tz);
}

/**
 * Computes UTC Date range [startUtc, endUtc] for a given shiftDate ("YYYY-MM-DD"),
 * shift startTime ("HH:MM"), hourBucket (0..7), and IANA timezone.
 */
export function computeBucketWindowUtc(
  shiftDate: string,
  shiftStartTime: string,
  hourBucket: number,
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
): { startTime: Date; endTime: Date } {
  const startMinutes = parseTimeMinutes(shiftStartTime);
  const startHour = Math.floor(startMinutes / 60);
  const startMinute = startMinutes % 60;
  const totalHour = startHour + hourBucket;
  const dayOffset = Math.floor(totalHour / 24);
  const localHour = totalHour % 24;
  const targetDate = dayOffset === 0 ? shiftDate : addDaysToIsoDate(shiftDate, dayOffset);

  const startTime = localDateTimeToUtc(targetDate, localHour, startMinute, timezone);
  const endTime = new Date(startTime.getTime() + 59 * 60 * 1000 + 59 * 1000);
  return { startTime, endTime };
}

/**
 * Converts a local calendar date & time in an IANA timezone into a UTC Date.
 * Uses iterative Intl offset correction so DST-observing and half-hour zones (e.g. IST +05:30)
 * resolve cleanly without external date libraries.
 */
export function localDateTimeToUtc(
  isoDate: string,
  hour: number,
  minute: number,
  timezone: string = DEFAULT_FACTORY_TIMEZONE,
): Date {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const targetAsUtcMs = Date.UTC(
    Number(yStr),
    Number(mStr) - 1,
    Number(dStr),
    hour,
    minute,
    0,
  );
  let candidateMs = targetAsUtcMs;

  // Two passes converge for all timezones including DST transitions
  for (let i = 0; i < 2; i += 1) {
    const parts = getLocalDateTimeParts(new Date(candidateMs), timezone);
    const actualAsUtcMs = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.localHour,
      parts.localMinute,
      parts.localSecond,
    );
    const diffMs = targetAsUtcMs - actualAsUtcMs;
    candidateMs += diffMs;
  }

  return new Date(candidateMs);
}
