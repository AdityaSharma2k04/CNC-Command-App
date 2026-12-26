import { z } from 'zod';

export const CreateGalleryImageSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    filePath: z.string().trim().min(1).optional(),
    externalUrl: z.string().trim().url().optional(),
    resolution: z
      .string()
      .trim()
      .regex(/^\d+x\d+$/, 'Resolution must be formatted as WxH')
      .nullable()
      .optional(),
    machineId: z.string().min(1).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).default([]),
  })
  .refine((val) => val.filePath !== undefined || val.externalUrl !== undefined, {
    message: 'Either filePath or externalUrl must be provided',
  });
export type CreateGalleryImageInput = z.infer<typeof CreateGalleryImageSchema>;

export const GalleryQuerySchema = z.object({
  machineId: z.string().min(1).optional(),
  tag: z.string().trim().optional(),
  search: z.string().trim().optional(),
});
export type GalleryQuery = z.infer<typeof GalleryQuerySchema>;

export const GalleryImageDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  filePath: z.string().nullable(),
  externalUrl: z.string().nullable(),
  resolvedUrl: z.string().nullable(),
  resolution: z.string().nullable(),
  machineId: z.string().nullable(),
  tags: z.array(z.string()),
});
export type GalleryImageDto = z.infer<typeof GalleryImageDtoSchema>;
