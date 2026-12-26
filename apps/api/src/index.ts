import { serve } from '@hono/node-server';
import { getEnv } from './lib/env.js';
import { app } from './app.js';

const cfg = getEnv();

serve(
  {
    fetch: app.fetch,
    hostname: '0.0.0.0',
    port: cfg.PORT,
  },
  (info) => {
    console.log(
      `[CNC Command API] listening on http://0.0.0.0:${info.port} (local: http://localhost:${info.port}, env=${cfg.NODE_ENV}, storage=${cfg.STORAGE_DRIVER})`,
    );
  },
);
