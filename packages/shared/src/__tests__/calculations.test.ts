import { describe, expect, it } from 'vitest';
import {
  calculateEffectiveDailyTarget,
  calculateMachineEfficiency,
  calculateOee,
  calculateQualityYield,
  calculateShiftEfficiency,
  calculateShiftTarget,
  calculateTargetAttainment,
  calculateWizardEfficiency,
} from '../calculations';

describe('calculations', () => {
  describe('calculateQualityYield', () => {
    it('returns 100.0 when good + scrap === 0 (zero-division safe)', () => {
      expect(calculateQualityYield(0, 0)).toBe(100.0);
    });

    it('returns rounded yield percentage for valid counts', () => {
      expect(calculateQualityYield(120, 3)).toBe(97.6);
      expect(calculateQualityYield(0, 5)).toBe(0);
      expect(calculateQualityYield(50, 0)).toBe(100);
    });
  });

  describe('Target Attainment', () => {
    it('defaults effectiveDailyTarget to 120 when dailyTarget <= 0', () => {
      expect(calculateEffectiveDailyTarget(0)).toBe(120);
      expect(calculateEffectiveDailyTarget(-10)).toBe(120);
      expect(calculateEffectiveDailyTarget(200)).toBe(200);
    });

    it('computes shiftTarget = 60 for default 120 across 2 active shifts and handles 0 shifts safely', () => {
      expect(calculateShiftTarget(120, 2)).toBe(60);
      expect(calculateShiftTarget(0, 2)).toBe(60);
      expect(calculateShiftTarget(120, 0)).toBe(120);
    });

    it('caps shiftEfficiency at 999 and avoids division by zero', () => {
      expect(calculateShiftEfficiency(5000, 60)).toBe(999);
      expect(calculateShiftEfficiency(42, 60)).toBe(70);
      expect(calculateShiftEfficiency(10, 0)).toBe(0);
      expect(calculateShiftEfficiency(0, 60)).toBe(0);
    });

    it('computes machineEfficiency safely when sumTarget is 0', () => {
      expect(calculateMachineEfficiency(100, 0)).toBe(0);
      expect(calculateMachineEfficiency(0, 100)).toBe(0);
      expect(calculateMachineEfficiency(42, 60)).toBe(70);
      expect(calculateMachineEfficiency(83, 120)).toBe(69.2);
    });

    it('computes combined target attainment', () => {
      expect(
        calculateTargetAttainment({
          produced: 42,
          dailyTarget: 0,
          activeShiftsCount: 2,
        }),
      ).toEqual({
        effectiveDailyTarget: 120,
        shiftTarget: 60,
        shiftEfficiency: 70,
      });
    });
  });

  describe('calculateOee', () => {
    it('handles zero plannedShiftMinutes and zero operatingMinutes safely', () => {
      const zeroPlanned = calculateOee({
        plannedShiftMinutes: 0,
        downtimeMinutes: 0,
        idealCycleTimeMin: 5,
        goodParts: 10,
      });
      expect(zeroPlanned.availability).toBe(0);
      expect(zeroPlanned.performance).toBe(0);
      expect(zeroPlanned.oee).toBe(0);

      const allDowntime = calculateOee({
        plannedShiftMinutes: 480,
        downtimeMinutes: 480,
        idealCycleTimeMin: 5,
        goodParts: 0,
      });
      expect(allDowntime.availability).toBe(0);
      expect(allDowntime.performance).toBe(0);
      expect(allDowntime.quality).toBe(1);
      expect(allDowntime.oee).toBe(0);
    });

    it('computes exact Availability, Performance, Quality, and OEE', () => {
      const result = calculateOee({
        plannedShiftMinutes: 480,
        downtimeMinutes: 48,
        idealCycleTimeMin: 10,
        goodParts: 36,
        scrapParts: 4,
      });
      // Availability = (480 - 48) / 480 = 0.9
      // Operating = 432 min; Performance = (10 * 40) / 432 = 0.9259259...
      // Quality = 36 / 40 = 0.9
      // OEE = round1(0.9 * (400 / 432) * 0.9 * 100) = round1(75.0) = 75
      expect(result.availability).toBeCloseTo(0.9, 5);
      expect(result.performance).toBeCloseTo(400 / 432, 5);
      expect(result.quality).toBeCloseTo(0.9, 5);
      expect(result.oee).toBe(75);
    });
  });

  describe('calculateWizardEfficiency', () => {
    it('returns 0 when totalHours is 0 (zero-division safe)', () => {
      const res = calculateWizardEfficiency({
        setupHours: 0,
        quantity: 0,
        cycleTimeMinutes: 0,
      });
      expect(res.totalHours).toBe(0);
      expect(res.estEfficiency).toBe(0);
    });

    it('computes estimated efficiency from setup hours and run hours', () => {
      const res = calculateWizardEfficiency({
        setupHours: 1.5,
        quantity: 50,
        cycleTimeMinutes: 12,
      });
      // runHours = (50 * 12) / 60 = 10h; totalHours = 11.5h; (10 / 11.5) * 100 = 86.956... -> 87.0
      expect(res.runHours).toBe(10);
      expect(res.totalHours).toBe(11.5);
      expect(res.estEfficiency).toBe(87);
    });
  });
});
