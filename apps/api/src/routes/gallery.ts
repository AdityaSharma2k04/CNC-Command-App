import { Hono } from 'hono';
import { CreateGalleryImageSchema, GalleryQuerySchema } from '@cnc/shared';
import { prisma } from '../lib/db.js';
import { HttpError, parseJsonBody, parseQuery } from '../lib/http.js';
import { getStorageProvider, resolveMediaUrl } from '../lib/storage.js';
import {
  requireAuth,
  requirePermission,
  type AppEnv,
} from '../middleware/auth.js';

export const galleryRouter = new Hono<AppEnv>();

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'image';
}

galleryRouter.get(
  '/',
  requireAuth,
  requirePermission('picture_gallery'),
  async (c) => {
    const query = parseQuery(c, GalleryQuerySchema);
    const images = await prisma.galleryImage.findMany({
      where: {
        ...(query.machineId ? { machineId: query.machineId } : {}),
        ...(query.tag ? { tags: { has: query.tag } } : {}),
        ...(query.search
          ? { title: { contains: query.search, mode: 'insensitive' } }
          : {}),
      },
      include: {
        machine: { select: { id: true, machineCode: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formatted = await Promise.all(
      images.map(async (img) => ({
        ...img,
        resolvedUrl: await resolveMediaUrl(img.filePath, img.externalUrl),
      })),
    );
    return c.json(formatted);
  },
);

galleryRouter.post(
  '/',
  requireAuth,
  requirePermission('picture_gallery'),
  async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    let title: string;
    let filePath: string | null = null;
    let externalUrl: string | null = null;
    let resolution: string | null = null;
    let machineId: string | null = null;
    let tags: string[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await c.req.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        throw new HttpError(400, 'FILE_REQUIRED', 'Expected multipart "file" upload.');
      }
      if (!file.type.startsWith('image/')) {
        throw new HttpError(400, 'INVALID_FILE_TYPE', 'Only image/* uploads are allowed.');
      }
      if (file.size === 0 || file.size > 10 * 1024 * 1024) {
        throw new HttpError(400, 'INVALID_FILE_SIZE', 'Image must be <= 10 MB.');
      }

      const rawTitle = formData.get('title');
      title =
        typeof rawTitle === 'string' && rawTitle.trim().length > 0
          ? rawTitle.trim()
          : file.name;
      const rawRes = formData.get('resolution');
      if (typeof rawRes === 'string' && /^\d+x\d+$/.test(rawRes.trim())) {
        resolution = rawRes.trim();
      }
      const rawMachineId = formData.get('machineId');
      if (typeof rawMachineId === 'string' && rawMachineId.trim().length > 0) {
        machineId = rawMachineId.trim();
      }
      const rawTags = formData.get('tags');
      if (typeof rawTags === 'string' && rawTags.trim().length > 0) {
        tags = rawTags
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t.length > 0);
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const key = `gallery/${Date.now()}-${sanitizeFilename(file.name)}`;
      await getStorageProvider().save(bytes, key, file.type);
      filePath = key;
    } else {
      const body = await parseJsonBody(c, CreateGalleryImageSchema);
      title = body.title;
      filePath = body.filePath ?? null;
      externalUrl = body.externalUrl ?? null;
      resolution = body.resolution ?? null;
      machineId = body.machineId ?? null;
      tags = body.tags;
    }

    const created = await prisma.galleryImage.create({
      data: {
        title,
        filePath,
        externalUrl,
        resolution,
        machineId,
        tags,
      },
    });
    return c.json(
      {
        ...created,
        resolvedUrl: await resolveMediaUrl(created.filePath, created.externalUrl),
      },
      201,
    );
  },
);

galleryRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('machine_management'),
  async (c) => {
    const id = c.req.param('id');
    const existing = await prisma.galleryImage.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Gallery image not found.');
    }
    await prisma.galleryImage.delete({ where: { id } });
    if (existing.filePath && !/^https?:\/\//i.test(existing.filePath)) {
      await getStorageProvider().delete(existing.filePath).catch(() => {});
    }
    return c.json({ ok: true });
  },
);
