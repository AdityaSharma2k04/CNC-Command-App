export interface TargetAttainmentInput {
  produced: number;
  dailyTarget: number;
  activeShiftsCount: number;
}

export interface TargetAttainmentResult {
  effectiveDailyTarget: number;
  shiftTarget: number;
  shiftEfficiency: number;
}

export interface OeeInput {
  plannedShiftMinutes?: number;
  downtimeMinutes?: number;
  operatingMinutes?: number;
  idealCycleTimeMin: number;
  goodParts: number;
  scrapParts?: number;
}

export interface OeeResult {
  availability: number;
  performance: number;
  quality: number;
  availabilityPercent: number;
  performancePercent: number;
  qualityPercent: number;
  oee: number;
}

export interface WizardEfficiencyInput {
  setupHours: number;
  quantity: number;
  cycleTimeMinutes: number;
}

export interface WizardEfficiencyResult {
  setupHours: number;
  runHours: number;
  totalHours: number;
  totalMinutes: number;
  estEfficiency: number;
}

/**
 * Rounds a finite number to 1 decimal place; returns 0 for non-finite inputs.
 */
export function round1(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Clamps a finite number into [0, 1]; returns 0 for non-finite inputs.
 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Quality Yield %:
 * total = good + scrap; total === 0 ? 100.0 : round1((good / total) * 100)
 */
export function calculateQualityYield(good: number, scrap: number): number {
  const safeGood = Number.isFinite(good) ? Math.max(0, good) : 0;
  const safeScrap = Number.isFinite(scrap) ? Math.max(0, scrap) : 0;
  const total = safeGood + safeScrap;
  if (total <= 0) {
    return 100.0;
  }
  return round1((safeGood / total) * 100);
}

/**
 * Effective daily target defaults to 120 when dailyTarget <= 0.
 */
export function calculateEffectiveDailyTarget(dailyTarget: number): number {
  return Number.isFinite(dailyTarget) && dailyTarget > 0 ? dailyTarget : 120;
}

/**
 * Shift target = Math.max(1, Math.round(effectiveDailyTarget / Math.max(1, activeShiftsCount))).
 */
export function calculateShiftTarget(
  dailyTarget: number,
  activeShiftsCount: number,
): number {
  const effectiveDailyTarget = calculateEffectiveDailyTarget(dailyTarget);
  const safeShifts =
    Number.isFinite(activeShiftsCount) && activeShiftsCount > 0
      ? activeShiftsCount
      : 1;
  return Math.max(1, Math.round(effectiveDailyTarget / safeShifts));
}

/**
 * Shift efficiency % = Math.min(999, Math.round((produced / shiftTarget) * 100)), zero-division safe.
 */
export function calculateShiftEfficiency(
  produced: number,
  shiftTarget: number,
): number {
  if (
    !Number.isFinite(produced) ||
    produced <= 0 ||
    !Number.isFinite(shiftTarget) ||
    shiftTarget <= 0
  ) {
    return 0;
  }
  return Math.min(999, Math.round((produced / shiftTarget) * 100));
}

/**
 * Machine efficiency % = sumTarget > 0 ? Math.round((sumProduced / sumTarget) * 1000) / 10 : 0.
 */
export function calculateMachineEfficiency(
  sumProduced: number,
  sumTarget: number,
): number {
  if (
    !Number.isFinite(sumProduced) ||
    sumProduced <= 0 ||
    !Number.isFinite(sumTarget) ||
    sumTarget <= 0
  ) {
    return 0;
  }
  const value = Math.round((sumProduced / sumTarget) * 1000) / 10;
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Computes effectiveDailyTarget, shiftTarget, and shiftEfficiency together.
 */
export function calculateTargetAttainment(
  input: TargetAttainmentInput,
): TargetAttainmentResult {
  const effectiveDailyTarget = calculateEffectiveDailyTarget(input.dailyTarget);
  const shiftTarget = calculateShiftTarget(
    effectiveDailyTarget,
    input.activeShiftsCount,
  );
  const shiftEfficiency = calculateShiftEfficiency(input.produced, shiftTarget);
  return {
    effectiveDailyTarget,
    shiftTarget,
    shiftEfficiency,
  };
}

/**
 * Computes OEE and its Availability, Performance, and Quality components (zero-division safe).
 */
export function calculateOee(input: OeeInput): OeeResult {
  const plannedShiftMinutes =
    input.plannedShiftMinutes !== undefined &&
    Number.isFinite(input.plannedShiftMinutes)
      ? Math.max(0, input.plannedShiftMinutes)
      : 480;
  const downtimeMinutes =
    input.downtimeMinutes !== undefined && Number.isFinite(input.downtimeMinutes)
      ? Math.max(0, input.downtimeMinutes)
      : 0;

  const availability =
    plannedShiftMinutes > 0
      ? clamp01((plannedShiftMinutes - downtimeMinutes) / plannedShiftMinutes)
      : 0;

  const operatingMinutes =
    input.operatingMinutes !== undefined
      ? Number.isFinite(input.operatingMinutes)
        ? Math.max(0, input.operatingMinutes)
        : 0
      : Math.max(0, plannedShiftMinutes - downtimeMinutes);

  const goodParts = Number.isFinite(input.goodParts)
    ? Math.max(0, input.goodParts)
    : 0;
  const scrapParts =
    input.scrapParts !== undefined && Number.isFinite(input.scrapParts)
      ? Math.max(0, input.scrapParts)
      : 0;
  const totalParts = goodParts + scrapParts;
  const idealCycleTimeMin = Number.isFinite(input.idealCycleTimeMin)
    ? Math.max(0, input.idealCycleTimeMin)
    : 0;

  const performance =
    operatingMinutes > 0
      ? clamp01((idealCycleTimeMin * totalParts) / operatingMinutes)
      : 0;

  const quality = totalParts > 0 ? clamp01(goodParts / totalParts) : 1;
  const oee = round1(availability * performance * quality * 100);

  return {
    availability,
    performance,
    quality,
    availabilityPercent: round1(availability * 100),
    performancePercent: round1(performance * 100),
    qualityPercent: round1(quality * 100),
    oee,
  };
}

/**
 * Job Wizard Estimated Efficiency %:
 * totalHours = setupHours + (quantity * cycleTimeMinutes) / 60
 * estEfficiency = totalHours > 0 ? round1(((totalHours - setupHours) / totalHours) * 100) : 0
 */
export function calculateWizardEfficiency(
  input: WizardEfficiencyInput,
): WizardEfficiencyResult {
  const setupHours = Number.isFinite(input.setupHours)
    ? Math.max(0, input.setupHours)
    : 0;
  const quantity = Number.isFinite(input.quantity)
    ? Math.max(0, input.quantity)
    : 0;
  const cycleTimeMinutes = Number.isFinite(input.cycleTimeMinutes)
    ? Math.max(0, input.cycleTimeMinutes)
    : 0;

  const runHours = (quantity * cycleTimeMinutes) / 60;
  const totalHours = setupHours + runHours;
  const estEfficiency =
    totalHours > 0 ? round1(((totalHours - setupHours) / totalHours) * 100) : 0;

  return {
    setupHours,
    runHours,
    totalHours,
    totalMinutes: totalHours * 60,
    estEfficiency,
  };
}
