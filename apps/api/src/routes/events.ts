import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  SSE_HEARTBEAT_INTERVAL_MS,
  consumeSseTicket,
  issueSseTicket,
  subscribeSse,
} from '../lib/events.js';
import { HttpError } from '../lib/http.js';
import { requireAuth, type AppEnv } from '../middleware/auth.js';

export const eventsRouter = new Hono<AppEnv>();

// Issue single-use opaque ticket (30s TTL) via Bearer auth — zero JWTs in URLs
eventsRouter.post('/ticket', requireAuth, (c) => {
  const result = issueSseTicket();
  return c.json(result);
});

// Consume ticket immediately on connect and stream invalidation-only events + 20s heartbeat
eventsRouter.get('/', (c) => {
  const ticket = c.req.query('ticket');
  if (!consumeSseTicket(ticket)) {
    throw new HttpError(
      401,
      'INVALID_SSE_TICKET',
      'SSE ticket is missing, expired, or already used.',
    );
  }

  return streamSSE(c, async (stream) => {
    let closed = false;
    let resolveDone: (() => void) | null = null;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const writeQueue: Array<() => Promise<void>> = [];
    let flushing = false;
    const enqueue = (task: () => Promise<void>): void => {
      if (closed) return;
      writeQueue.push(task);
      if (!flushing) {
        flushing = true;
        void (async () => {
          while (writeQueue.length > 0 && !closed) {
            const next = writeQueue.shift();
            if (next) {
              try {
                await next();
              } catch {
                closed = true;
                resolveDone?.();
                break;
              }
            }
          }
          flushing = false;
        })();
      }
    };

    const unsubscribe = subscribeSse((event) => {
      enqueue(async () => {
        await stream.writeSSE({
          data: JSON.stringify(event),
        });
      });
    });

    const heartbeatTimer = setInterval(() => {
      enqueue(async () => {
        await stream.write(': heartbeat\n\n');
      });
    }, SSE_HEARTBEAT_INTERVAL_MS);

    stream.onAbort(() => {
      closed = true;
      clearInterval(heartbeatTimer);
      unsubscribe();
      resolveDone?.();
    });

    // Emit immediate connected comment so clients transition to 'connected'
    await stream.write(': connected\n\n');
    await donePromise;
  });
});
