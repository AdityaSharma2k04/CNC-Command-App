import { z } from 'zod';

export const CreatePartSchema = z.object({
  partNumber: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  drawingNumber: z.string().trim().max(80).nullable().optional(),
  revision: z.string().trim().max(24).nullable().optional(),
  material: z.string().trim().max(120).nullable().optional(),
  cycleTimeMinutes: z.number().nonnegative().nullable().optional(),
  setupTimeMinutes: z.number().nonnegative().nullable().optional(),
  tolerance: z.string().trim().max(80).nullable().optional(),
  surfaceFinish: z.string().trim().max(80).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  drawingPath: z.string().trim().max(500).nullable().optional(),
  galleryPaths: z.array(z.string().trim().min(1)).default([]),
});
export type CreatePartInput = z.infer<typeof CreatePartSchema>;

export const UpdatePartSchema = CreatePartSchema.partial();
export type UpdatePartInput = z.infer<typeof UpdatePartSchema>;

export const PartDtoSchema = z.object({
  id: z.string(),
  partNumber: z.string(),
  name: z.string(),
  drawingNumber: z.string().nullable(),
  revision: z.string().nullable(),
  material: z.string().nullable(),
  cycleTimeMinutes: z.number().nullable(),
  setupTimeMinutes: z.number().nullable(),
  tolerance: z.string().nullable(),
  surfaceFinish: z.string().nullable(),
  category: z.string().nullable(),
  drawingPath: z.string().nullable(),
  resolvedDrawingUrl: z.string().nullable().optional(),
  galleryPaths: z.array(z.string()),
  resolvedGalleryUrls: z.array(z.string()).optional(),
  isSystem: z.boolean(),
});
export type PartDto = z.infer<typeof PartDtoSchema>;
