import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { prisma } from './lib/db.js';
import { getEnv } from './lib/env.js';
import { HttpError } from './lib/http.js';
import type { AppEnv } from './middleware/auth.js';
import { attendanceRouter } from './routes/attendance.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { eventsRouter } from './routes/events.js';
import { galleryRouter } from './routes/gallery.js';
import { gcodesRouter } from './routes/gcodes.js';
import { inventoryRouter } from './routes/inventory.js';
import { jobsRouter } from './routes/jobs.js';
import { machinesRouter } from './routes/machines.js';
import { messagesRouter } from './routes/messages.js';
import { partsRouter } from './routes/parts.js';
import { productionLogsRouter } from './routes/productionLogs.js';
import { reportsRouter } from './routes/reports.js';
import { settingsRouter } from './routes/settings.js';
import { testRouter } from './routes/test.js';
import { timelineRouter } from './routes/timeline.js';
import { uploadsRouter } from './routes/uploads.js';

function isAllowedOrigin(origin: string | undefined, allowedList: string[]): boolean {
  if (!origin) return true; // Missing origin (CLI, native clients, same-origin)
  if (origin === 'null') return true; // Electron file://
  if (origin === 'https://localhost') return true; // Capacitor Android
  if (origin === 'capacitor://localhost') return true; // Capacitor iOS/WebView
  if (/^http:\/\/localhost(:\d+)?$/i.test(origin)) return true;
  if (/^http:\/\/127\.0\.0\.1(:\d+)?$/i.test(origin)) return true;
  return allowedList.includes(origin);
}

export function createApp(): Hono<AppEnv> {
  const cfg = getEnv();
  const app = new Hono<AppEnv>();

  app.use(
    '*',
    cors({
      origin: (origin) =>
        isAllowedOrigin(origin, cfg.CORS_ORIGINS) ? origin || '*' : null,
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      exposeHeaders: ['Content-Length'],
      credentials: false,
      maxAge: 600,
    }),
  );

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (
        err.status === 429 &&
        typeof err.details === 'object' &&
        err.details !== null &&
        'retryAfterSeconds' in err.details
      ) {
        const retryAfterSeconds = Number(
          (err.details as { retryAfterSeconds: unknown }).retryAfterSeconds,
        );
        return c.json(
          {
            error: err.code,
            message: err.message,
            retryAfterSeconds,
          },
          429,
        );
      }
      return c.json(
        {
          error: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
        err.status,
      );
    }

    console.error('[API ERROR]', err);
    return c.json(
      {
        error: 'INTERNAL_SERVER_ERROR',
        message:
          cfg.NODE_ENV === 'production'
            ? 'An unexpected server error occurred.'
            : err instanceof Error
              ? err.message
              : 'Internal server error',
      },
      500,
    );
  });

  app.notFound((c) =>
    c.json(
      { error: 'NOT_FOUND', message: `Route not found: ${c.req.method} ${c.req.path}` },
      404,
    ),
  );

  app.get('/health', (c) => c.json({ ok: true, service: '@cnc/api' }));

  app.get('/api/health', async (c) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return c.json({ status: 'ok', db: 'connected' });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Database connectivity check failed.';
      return c.json(
        {
          status: 'error',
          db: 'disconnected',
          message:
            cfg.NODE_ENV === 'production'
              ? 'Database is unreachable.'
              : message,
        },
        503,
      );
    }
  });

  // Mount domain routers
  app.route('/api/auth', authRouter);
  app.route('/api/events', eventsRouter);
  app.route('/api/uploads', uploadsRouter);
  app.route('/api/dashboard', dashboardRouter);
  app.route('/api/machines', machinesRouter);
  app.route('/api/parts', partsRouter);
  app.route('/api/jobs', jobsRouter);
  app.route('/api/timeline', timelineRouter);
  app.route('/api/gcodes', gcodesRouter);
  app.route('/api/inventory', inventoryRouter);
  app.route('/api/attendance', attendanceRouter);
  app.route('/api/gallery', galleryRouter);
  app.route('/api/production-logs', productionLogsRouter);
  app.route('/api/reports', reportsRouter);
  app.route('/api/messages', messagesRouter);
  app.route('/api/settings', settingsRouter);

  // Test-only routes mounted STRICTLY when NODE_ENV === 'test' && ENABLE_TEST_ROUTES === 'true'
  if (cfg.NODE_ENV === 'test' && cfg.ENABLE_TEST_ROUTES) {
    app.route('/api/test', testRouter);
  }

  return app;
}

export const app = createApp();
