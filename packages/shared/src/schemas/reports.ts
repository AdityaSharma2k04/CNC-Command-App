import { z } from 'zod';
import { IsoDateStringSchema } from './enums';

export const ReportsQuerySchema = z.object({
  from: IsoDateStringSchema.optional(),
  to: IsoDateStringSchema.optional(),
});
export type ReportsQuery = z.infer<typeof ReportsQuerySchema>;

export const ReportsKpiSummarySchema = z.object({
  goodParts: z.number().int().nonnegative(),
  scrapParts: z.number().int().nonnegative(),
  qualityYield: z.number().nonnegative(),
  targetAttainment: z.number().nonnegative(),
  availabilityPercent: z.number().nonnegative(),
  performancePercent: z.number().nonnegative(),
  qualityPercent: z.number().nonnegative(),
  oeePercent: z.number().nonnegative(),
});
export type ReportsKpiSummary = z.infer<typeof ReportsKpiSummarySchema>;
