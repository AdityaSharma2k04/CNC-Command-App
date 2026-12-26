import { Hono } from 'hono';
import {
  CreateGCodeFileSchema,
  MAX_GCODE_CONTENT_BYTES,
  UpdateGCodeFileSchema,
  parseGCode,
} from '@cnc/shared';
import { prisma } from '../lib/db.js';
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

export const gcodesRouter = new Hono<AppEnv>();

const ALLOWED_EXTENSIONS = ['.nc', '.gcode', '.ncf', '.tap', '.txt'];

function assertValidExtension(fileName: string): void {
  const lower = fileName.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new HttpError(
      400,
      'INVALID_FILE_EXTENSION',
      `Allowed G-Code extensions: ${ALLOWED_EXTENSIONS.join(', ')}`,
    );
  }
}

function computeGCodeStats(content: string): {
  linesCount: number;
  sizeKb: number;
} {
  const parsed = parseGCode(content);
  const bytes = Buffer.byteLength(content, 'utf8');
  return {
    linesCount: parsed.lineCount,
    sizeKb: Math.round((bytes / 1024) * 100) / 100,
  };
}

gcodesRouter.get(
  '/',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const search = c.req.query('search')?.trim();
    const files = await prisma.gCodeFile.findMany({
      where: search
        ? {
            OR: [
              { fileName: { contains: search, mode: 'insensitive' } },
              { folder: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: [{ folder: 'asc' }, { fileName: 'asc' }],
    });

    const folders: Record<string, typeof files> = {};
    for (const file of files) {
      if (!folders[file.folder]) {
        folders[file.folder] = [];
      }
      folders[file.folder].push(file);
    }

    return c.json({ files, folders });
  },
);

gcodesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const id = c.req.param('id');
    const file = await prisma.gCodeFile.findUnique({ where: { id } });
    if (!file) {
      throw new HttpError(404, 'GCODE_NOT_FOUND', 'G-Code file not found.');
    }
    return c.json(file);
  },
);

gcodesRouter.post(
  '/',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    let fileName: string;
    let folder = '01_Production_Mill';
    let content: string;
    let isActive = true;

    if (contentType.includes('multipart/form-data')) {
      const formData = await c.req.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        throw new HttpError(400, 'FILE_REQUIRED', 'Expected multipart "file" upload.');
      }
      if (file.size > MAX_GCODE_CONTENT_BYTES) {
        throw new HttpError(400, 'FILE_TOO_LARGE', 'G-Code file exceeds 2 MB limit.');
      }
      fileName = file.name.trim();
      const folderField = formData.get('folder');
      if (typeof folderField === 'string' && folderField.trim().length > 0) {
        folder = folderField.trim();
      }
      content = await file.text();
      assertValidExtension(fileName);
    } else {
      const body = await parseJsonBody(c, CreateGCodeFileSchema);
      fileName = body.fileName;
      folder = body.folder;
      content = body.content;
      isActive = body.isActive;
      assertValidExtension(fileName);
    }

    const stats = computeGCodeStats(content);

    try {
      const created = await prisma.gCodeFile.create({
        data: {
          fileName,
          folder,
          content,
          linesCount: stats.linesCount,
          sizeKb: stats.sizeKb,
          isActive,
        },
      });
      return c.json(created, 201);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw new HttpError(
          409,
          'GCODE_EXISTS',
          `File "${fileName}" already exists in folder "${folder}".`,
        );
      }
      throw err;
    }
  },
);

async function handleUpdateGCode(
  id: string,
  body: ReturnType<typeof UpdateGCodeFileSchema.parse>,
) {
  const existing = await prisma.gCodeFile.findUnique({ where: { id } });
  if (!existing) {
    throw new HttpError(404, 'GCODE_NOT_FOUND', 'G-Code file not found.');
  }
  if (body.fileName !== undefined) {
    assertValidExtension(body.fileName);
  }
  const nextContent = body.content ?? existing.content;
  const stats = computeGCodeStats(nextContent);

  return prisma.gCodeFile.update({
    where: { id },
    data: {
      ...body,
      linesCount: stats.linesCount,
      sizeKb: stats.sizeKb,
    },
  });
}

gcodesRouter.put(
  '/:id',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateGCodeFileSchema);
    return c.json(await handleUpdateGCode(id, body));
  },
);

gcodesRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const id = c.req.param('id');
    const body = await parseJsonBody(c, UpdateGCodeFileSchema);
    return c.json(await handleUpdateGCode(id, body));
  },
);

gcodesRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('g_code'),
  async (c) => {
    const id = c.req.param('id');
    try {
      await prisma.gCodeFile.delete({ where: { id } });
      return c.json({ ok: true });
    } catch (err) {
      if (isPrismaNotFoundError(err)) {
        throw new HttpError(404, 'GCODE_NOT_FOUND', 'G-Code file not found.');
      }
      throw err;
    }
  },
);
