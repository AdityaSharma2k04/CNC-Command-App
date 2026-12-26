import { Hono } from 'hono';
import { resetAllRateLimits } from '../lib/rateLimit.js';

export const testRouter = new Hono();

testRouter.post('/reset-rate-limits', (c) => {
  resetAllRateLimits();
  return c.json({ ok: true });
});
