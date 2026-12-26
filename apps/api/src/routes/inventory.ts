import { Hono } from 'hono';
import {
  CreateFastenerSchema,
  CreateMaterialSchema,
  CreateToolSchema,
  CreateToolTypeSchema,
  RestockInventorySchema,
  UpdateFastenerSchema,
  UpdateMaterialSchema,
  UpdateToolSchema,
  UpdateToolTypeSchema,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { emitSseEvent } from '../lib/events.js';
import {
  HttpError,
  isPrismaNotFoundError,
  isPrismaUniqueError,
  parseJsonBody,
} from '../lib/http.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const inventoryRouter = new Hono<AppEnv>();

// Unified Low-Stock Alerts across ToolTypes, Fasteners (fastener + misc), AND Materials
inventoryRouter.get(
  '/alerts',
  requireAuth,
  requirePermission('inventory'),
  async (c) => {
    const [toolTypes, fasteners, materials] = await Promise.all([
      prisma.toolType.findMany({ orderBy: { name: 'asc' } }),
      prisma.fastener.findMany({ orderBy: { typeIdentifier: 'asc' } }),
      prisma.material.findMany({ orderBy: { materialCode: 'asc' } }),
    ]);

    const lowToolTypes = toolTypes
      .filter((t) => t.qty <= t.lowStockLevel)
      .map((t) => ({
        id: t.id,
        itemType: 'tool_type' as const,
        name: t.name,
        code: t.isoCode ?? null,
        qty: t.qty,
        threshold: t.lowStockLevel,
      }));

    const lowFasteners = fasteners
      .filter((f) => f.qty <= f.lowStockLevel)
      .map((f) => ({
        id: f.id,
        itemType: f.category === 'misc' ? ('misc' as const) : ('fastener' as const),
        name: f.typeIdentifier,
        code: f.alloy ?? null,
        qty: f.qty,
        threshold: f.lowStockLevel,
      }));

    const lowMaterials = materials
      .filter((m) => m.quantityInStock <= m.reorderLevel)
      .map((m) => ({
        id: m.id,
        itemType: 'material' as const,
        name: m.name,
        code: m.materialCode,
        qty: m.quantityInStock,
        threshold: m.reorderLevel,
        unit: m.unit,
      }));

    return c.json({
      toolTypes: lowToolTypes,
      fasteners: lowFasteners,
      materials: lowMaterials,
      totalCount:
        lowToolTypes.length + lowFasteners.length + lowMaterials.length,
    });
  },
);

// ---- TOOLS (Tool Crib) ----
inventoryRouter.get(
  '/tools',
  requireAuth,
  requirePermission('inventory'),
  async (c) => {
    return c.json(await prisma.tool.findMany({ orderBy: { toolCode: 'asc' } }));
  },
);

inventoryRouter.post(
  '/tools',
  requireAuth,
  requirePermission('tooling_management'),
  async (c) => {
    const body = await parseJsonBody(c, CreateToolSchema);
    try {
      const created = await prisma.tool.create({ data: body });
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(409, 'TOOL_CODE_EXISTS', 'Tool code already exists.');
      }
      throw err;
    }
  },
);

inventoryRouter.patch(
  '/tools/:id',
  requireAuth,
  requirePermission('tooling_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateToolSchema);
    try {
      return c.json(await prisma.tool.update({ where: { id }, data: body }));
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'TOOL_NOT_FOUND', 'Tool not found.');
      }
      throw err;
    }
  },
);

inventoryRouter.post(
  '/tools/:id/restock',
  requireAuth,
  requirePermission('tooling_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, RestockInventorySchema);
    const updated = await prisma.tool.update({
      where: { id },
      data: { quantity: { increment: Math.round(body.addQty) } },
    });
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

inventoryRouter.delete(
  '/tools/:id',
  requireAuth,
  requirePermission('tooling_management'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.tool.delete({ where: { id } });
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'TOOL_NOT_FOUND', 'Tool not found.');
      }
      throw err;
    }
  },
);

// ---- TOOL TYPES ----
inventoryRouter.get(
  '/tool-types',
  requireAuth,
  requirePermission('inventory'),
  async (c) => {
    return c.json(await prisma.toolType.findMany({ orderBy: { name: 'asc' } }));
  },
);

inventoryRouter.post(
  '/tool-types',
  requireAuth,
  requirePermission('add_new_tool_type'),
  async (c) => {
    const body = await parseJsonBody(c, CreateToolTypeSchema);
    const created = await prisma.toolType.create({ data: body });
    emitSseEvent('alert.updated');
    return c.json(created, 201);
  },
);

inventoryRouter.patch(
  '/tool-types/:id',
  requireAuth,
  requirePermission('add_new_tool_type'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateToolTypeSchema);
    try {
      const updated = await prisma.toolType.update({ where: { id }, data: body });
      emitSseEvent('alert.updated');
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'TOOL_TYPE_NOT_FOUND', 'Tool type not found.');
      }
      throw err;
    }
  },
);

inventoryRouter.post(
  '/tool-types/:id/restock',
  requireAuth,
  requirePermission('add_new_tool_type'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, RestockInventorySchema);
    const updated = await prisma.toolType.update({
      where: { id },
      data: { qty: { increment: Math.round(body.addQty) } },
    });
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

inventoryRouter.delete(
  '/tool-types/:id',
  requireAuth,
  requirePermission('add_new_tool_type'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.toolType.delete({ where: { id } });
      emitSseEvent('alert.updated');
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'TOOL_TYPE_NOT_FOUND', 'Tool type not found.');
      }
      throw err;
    }
  },
);

// ---- FASTENERS & MISC ----
inventoryRouter.get(
  '/fasteners',
  requireAuth,
  requirePermission('inventory'),
  async (c) => {
    const category = c.req.query('category');
    return c.json(
      await prisma.fastener.findMany({
        where:
          category === 'fastener' || category === 'misc'
            ? { category }
            : undefined,
        orderBy: { typeIdentifier: 'asc' },
      }),
    );
  },
);

inventoryRouter.post(
  '/fasteners',
  requireAuth,
  requirePermission('fastener_management'),
  async (c) => {
    const body = await parseJsonBody(c, CreateFastenerSchema);
    const created = await prisma.fastener.create({ data: body });
    emitSseEvent('alert.updated');
    return c.json(created, 201);
  },
);

inventoryRouter.patch(
  '/fasteners/:id',
  requireAuth,
  requirePermission('fastener_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateFastenerSchema);
    try {
      const updated = await prisma.fastener.update({ where: { id }, data: body });
      emitSseEvent('alert.updated');
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'FASTENER_NOT_FOUND', 'Fastener not found.');
      }
      throw err;
    }
  },
);

inventoryRouter.post(
  '/fasteners/:id/restock',
  requireAuth,
  requirePermission('fastener_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, RestockInventorySchema);
    const updated = await prisma.fastener.update({
      where: { id },
      data: { qty: { increment: Math.round(body.addQty) } },
    });
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

inventoryRouter.delete(
  '/fasteners/:id',
  requireAuth,
  requirePermission('fastener_management'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.fastener.delete({ where: { id } });
      emitSseEvent('alert.updated');
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'FASTENER_NOT_FOUND', 'Fastener not found.');
      }
      throw err;
    }
  },
);

// ---- MATERIALS ----
inventoryRouter.get(
  '/materials',
  requireAuth,
  requirePermission('inventory'),
  async (c) => {
    return c.json(
      await prisma.material.findMany({ orderBy: { materialCode: 'asc' } }),
    );
  },
);

inventoryRouter.post(
  '/materials',
  requireAuth,
  requirePermission('inventory_management'),
  async (c) => {
    const body = await parseJsonBody(c, CreateMaterialSchema);
    try {
      const created = await prisma.material.create({ data: body });
      emitSseEvent('alert.updated');
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'MATERIAL_CODE_EXISTS',
          'Material code already exists.',
        );
      }
      throw err;
    }
  },
);

inventoryRouter.patch(
  '/materials/:id',
  requireAuth,
  requirePermission('inventory_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateMaterialSchema);
    try {
      const updated = await prisma.material.update({ where: { id }, data: body });
      emitSseEvent('alert.updated');
      return c.json(updated);
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'MATERIAL_NOT_FOUND', 'Material not found.');
      }
      throw err;
    }
  },
);

inventoryRouter.post(
  '/materials/:id/restock',
  requireAuth,
  requirePermission('inventory_management'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, RestockInventorySchema);
    const updated = await prisma.material.update({
      where: { id },
      data: { quantityInStock: { increment: body.addQty } },
    });
    emitSseEvent('alert.updated');
    return c.json(updated);
  },
);

inventoryRouter.delete(
  '/materials/:id',
  requireAuth,
  requirePermission('inventory_management'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.material.delete({ where: { id } });
      emitSseEvent('alert.updated');
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'MATERIAL_NOT_FOUND', 'Material not found.');
      }
      throw err;
    }
  },
);
