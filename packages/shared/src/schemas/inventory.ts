import { z } from 'zod';
import {
  FastenerCategorySchema,
  FastenerDriveTypeSchema,
  MaterialFormSchema,
  MaterialUnitSchema,
  ToolCategorySchema,
  ToolDirectionSchema,
  ToolMaterialSchema,
  ToolStatusSchema,
  ToolTypeStatusSchema,
} from './enums';

export const CreateToolSchema = z.object({
  toolCode: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  type: ToolCategorySchema,
  diameter: z.string().trim().max(40).nullable().optional(),
  flutes: z.number().int().positive().nullable().optional(),
  material: ToolMaterialSchema,
  coating: z.string().trim().max(60).nullable().optional(),
  quantity: z.number().int().min(0).default(1),
  status: ToolStatusSchema.default('available'),
  location: z.string().trim().max(80).nullable().optional(),
  expectedLifeMinutes: z.number().int().positive().nullable().optional(),
  usedMinutes: z.number().int().min(0).default(0),
});
export type CreateToolInput = z.infer<typeof CreateToolSchema>;

export const UpdateToolSchema = CreateToolSchema.partial();
export type UpdateToolInput = z.infer<typeof UpdateToolSchema>;

export const ToolInsertSchema = z.object({
  code: z.string().trim().min(1).max(64),
  shape: z.string().trim().min(1).max(64),
});
export type ToolInsert = z.infer<typeof ToolInsertSchema>;

export const CreateToolTypeSchema = z.object({
  name: z.string().trim().min(1).max(160),
  status: ToolTypeStatusSchema.default('active'),
  isoCode: z.string().trim().max(40).nullable().optional(),
  qty: z.number().int().min(0).default(0),
  diameter: z.string().trim().max(40).nullable().optional(),
  material: z.string().trim().max(80).nullable().optional(),
  lowStockLevel: z.number().int().min(0).default(2),
  inserts: z.array(ToolInsertSchema).default([]),
  shank: z.string().trim().max(60).nullable().optional(),
  direction: ToolDirectionSchema.nullable().optional(),
  radius: z.string().trim().max(40).nullable().optional(),
  icon: z.string().trim().min(1).max(40).default('wrench'),
});
export type CreateToolTypeInput = z.infer<typeof CreateToolTypeSchema>;

export const UpdateToolTypeSchema = CreateToolTypeSchema.partial();
export type UpdateToolTypeInput = z.infer<typeof UpdateToolTypeSchema>;

export const CreateFastenerSchema = z.object({
  typeIdentifier: z.string().trim().min(1).max(160),
  alloy: z.string().trim().max(80).nullable().optional(),
  threadPitch: z.string().trim().max(40).nullable().optional(),
  screwLength: z.string().trim().max(40).nullable().optional(),
  qty: z.number().int().min(0).default(0),
  driveType: FastenerDriveTypeSchema.nullable().optional(),
  spares: z.array(z.string().trim().min(1)).default([]),
  category: FastenerCategorySchema.default('fastener'),
  lowStockLevel: z.number().int().min(0).default(5),
});
export type CreateFastenerInput = z.infer<typeof CreateFastenerSchema>;

export const UpdateFastenerSchema = CreateFastenerSchema.partial();
export type UpdateFastenerInput = z.infer<typeof UpdateFastenerSchema>;

export const CreateMaterialSchema = z.object({
  materialCode: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(160),
  grade: z.string().trim().max(80).nullable().optional(),
  form: MaterialFormSchema,
  dimensions: z.string().trim().max(120).nullable().optional(),
  quantityInStock: z.number().min(0).default(0),
  unit: MaterialUnitSchema,
  reorderLevel: z.number().min(0).default(10),
  location: z.string().trim().max(80).nullable().optional(),
  supplier: z.string().trim().max(120).nullable().optional(),
  costPerUnit: z.number().min(0).nullable().optional(),
});
export type CreateMaterialInput = z.infer<typeof CreateMaterialSchema>;

export const UpdateMaterialSchema = CreateMaterialSchema.partial();
export type UpdateMaterialInput = z.infer<typeof UpdateMaterialSchema>;

export const RestockInventorySchema = z.object({
  addQty: z.number().positive(),
});
export type RestockInventoryInput = z.infer<typeof RestockInventorySchema>;

export const ToolDtoSchema = CreateToolSchema.extend({
  id: z.string(),
});
export type ToolDto = z.infer<typeof ToolDtoSchema>;

export const ToolTypeDtoSchema = CreateToolTypeSchema.extend({
  id: z.string(),
});
export type ToolTypeDto = z.infer<typeof ToolTypeDtoSchema>;

export const FastenerDtoSchema = CreateFastenerSchema.extend({
  id: z.string(),
});
export type FastenerDto = z.infer<typeof FastenerDtoSchema>;

export const MaterialDtoSchema = CreateMaterialSchema.extend({
  id: z.string(),
});
export type MaterialDto = z.infer<typeof MaterialDtoSchema>;
