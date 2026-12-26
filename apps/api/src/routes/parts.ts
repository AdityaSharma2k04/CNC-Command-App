import { Hono } from 'hono';
import { CreatePartSchema, UpdatePartSchema } from '@cnc/shared';
import { prisma } from '../lib/db.js';
import {
  HttpError,
  isPrismaUniqueError,
  parseJsonBody,
} from '../lib/http.js';
import { getStorageProvider, resolveMediaUrl } from '../lib/storage.js';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';
import type { Part } from '../generated/prisma/client.js';

export const partsRouter = new Hono<AppEnv>();

async function formatPart(part: Part) {
  const resolvedDrawingUrl = await resolveMediaUrl(part.drawingPath);
  const resolvedGalleryUrls = await Promise.all(
    part.galleryPaths.map(async (p) => (await resolveMediaUrl(p)) ?? p),
  );
  return {
    ...part,
    resolvedDrawingUrl,
    resolvedGalleryUrls,
  };
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'drawing';
}

partsRouter.get(
  '/',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const includeSystem = c.req.query('includeSystem') === 'true';
    const parts = await prisma.part.findMany({
      where: includeSystem ? undefined : { isSystem: false },
      orderBy: { partNumber: 'asc' },
    });
    const formatted = await Promise.all(parts.map(formatPart));
    return c.json(formatted);
  },
);

partsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('machine_monitor'),
  async (c) => {
    const id = c.req.param('id');
    const part = await prisma.part.findUnique({ where: { id } });
    if (!part) {
      throw new HttpError(404, 'PART_NOT_FOUND', 'Part not found.');
    }
    return c.json(await formatPart(part));
  },
);

partsRouter.post(
  '/',
  requireAuth,
  requireAnyPermission(['new_job_creation', 'job_scheduler']),
  async (c) => {
    const body = await parseJsonBody(c, CreatePartSchema);
    try {
      const created = await prisma.part.create({ data: body });
      return c.json(await formatPart(created), 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'PART_NUMBER_EXISTS',
          `Part number "${body.partNumber}" already exists.`,
        );
      }
      throw err;
    }
  },
);

partsRouter.patch(
  '/:id',
  requireAuth,
  requireAnyPermission(['new_job_creation', 'job_scheduler']),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdatePartSchema);
    const existing = await prisma.part.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, 'PART_NOT_FOUND', 'Part not found.');
    }
    const updated = await prisma.part.update({ where: { id }, data: body });
    return c.json(await formatPart(updated));
  },
);

partsRouter.post(
  '/:id/drawing',
  requireAuth,
  requireAnyPermission(['new_job_creation', 'job_scheduler']),
  async (c) => {
    const id = c.req.param('id');
    const existing = await prisma.part.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, 'PART_NOT_FOUND', 'Part not found.');
    }

    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      throw new HttpError(400, 'FILE_REQUIRED', 'Expected multipart "file" upload.');
    }
    if (file.size === 0 || file.size > 15 * 1024 * 1024) {
      throw new HttpError(
        400,
        'INVALID_FILE_SIZE',
        'Drawing file must be between 1 byte and 15 MB.',
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const key = `drawings/${id}/${Date.now()}-${sanitizeFilename(file.name)}`;
    await getStorageProvider().save(
      bytes,
      key,
      file.type || 'application/octet-stream',
    );

    const updated = await prisma.part.update({
      where: { id },
      data: { drawingPath: key },
    });
    return c.json(await formatPart(updated));
  },
);

partsRouter.get(
  '/:id/drawing',
  requireAuth,
  requirePermission('technical_drawing_viewer'),
  async (c) => {
    const id = c.req.param('id');
    const part = await prisma.part.findUnique({
      where: { id },
      select: { id: true, partNumber: true, drawingNumber: true, drawingPath: true },
    });
    if (!part) {
      throw new HttpError(404, 'PART_NOT_FOUND', 'Part not found.');
    }
    const resolvedUrl = await resolveMediaUrl(part.drawingPath);
    return c.json({
      partId: part.id,
      partNumber: part.partNumber,
      drawingNumber: part.drawingNumber,
      drawingPath: part.drawingPath,
      resolvedUrl,
    });
  },
);
