import { z } from 'zod';

export const MAX_GCODE_CONTENT_BYTES = 2 * 1024 * 1024;

export function getUtf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.codePointAt(i);
    if (code === undefined) {
      continue;
    }
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code <= 0xffff) {
      bytes += 3;
    } else {
      bytes += 4;
      i += 1;
    }
  }
  return bytes;
}

export const CreateGCodeFileSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  folder: z.string().trim().min(1).max(120).default('01_Production_Mill'),
  content: z
    .string()
    .refine(
      (value) => getUtf8ByteLength(value) <= MAX_GCODE_CONTENT_BYTES,
      'G-Code file exceeds 2 MB size limit',
    ),
  isActive: z.boolean().default(true),
});
export type CreateGCodeFileInput = z.infer<typeof CreateGCodeFileSchema>;

export const UpdateGCodeFileSchema = CreateGCodeFileSchema.partial();
export type UpdateGCodeFileInput = z.infer<typeof UpdateGCodeFileSchema>;

export const GCodeFileDtoSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  folder: z.string(),
  content: z.string(),
  linesCount: z.number().int().nonnegative(),
  sizeKb: z.number().nonnegative(),
  isActive: z.boolean(),
});
export type GCodeFileDto = z.infer<typeof GCodeFileDtoSchema>;
