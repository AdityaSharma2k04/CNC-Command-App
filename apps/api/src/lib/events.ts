import { randomBytes } from 'node:crypto';
import type { SseEventPayload, SseEventType } from '@cnc/shared';

export const SSE_TICKET_TTL_MS = 30 * 1000;
export const SSE_HEARTBEAT_INTERVAL_MS = 20 * 1000;

type SseListener = (event: SseEventPayload) => void;

const tickets = new Map<string, number>();
const listeners = new Set<SseListener>();

export function issueSseTicket(): { ticket: string; expiresInSeconds: number } {
  const now = Date.now();
  // Prune expired tickets opportunistically
  for (const [key, expiresAt] of tickets.entries()) {
    if (expiresAt <= now) {
      tickets.delete(key);
    }
  }
  const ticket = randomBytes(32).toString('base64url');
  tickets.set(ticket, now + SSE_TICKET_TTL_MS);
  return {
    ticket,
    expiresInSeconds: SSE_TICKET_TTL_MS / 1000,
  };
}

/**
 * Single-use ticket consumption: deletes the ticket immediately on connect.
 */
export function consumeSseTicket(ticket: string | undefined): boolean {
  if (!ticket || ticket.trim().length === 0) {
    return false;
  }
  const expiresAt = tickets.get(ticket);
  if (expiresAt === undefined) {
    return false;
  }
  tickets.delete(ticket);
  return expiresAt > Date.now();
}

export function subscribeSse(listener: SseListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Emits an invalidation-only SSE event ({ type, id? }) with zero entity data or PII.
 */
export function emitSseEvent(type: SseEventType, id?: string): void {
  const payload: SseEventPayload = id !== undefined ? { type, id } : { type };
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      // Ignore closed stream listener errors
    }
  }
}

export function clearSseStateForTest(): void {
  tickets.clear();
}
