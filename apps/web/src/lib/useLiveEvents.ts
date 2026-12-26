import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SseEventPayload, SseTicketResponse } from '@cnc/shared';
import { apiClient } from './apiClient';
import { useAuth } from './authContext';
import { resolveApiBaseUrl } from './storage';

export type SseConnectionState = 'connected' | 'reconnecting' | 'disconnected';

const BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];

export function useLiveEvents(): SseConnectionState {
  const { isAuthenticated, refreshMe } = useAuth();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<SseConnectionState>('disconnected');
  const refreshMeRef = useRef(refreshMe);
  refreshMeRef.current = refreshMe;

  useEffect(() => {
    if (!isAuthenticated) {
      setStatus('disconnected');
      return;
    }

    let cancelled = false;
    let currentSource: EventSource | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const cleanupSource = () => {
      if (currentSource) {
        currentSource.close();
        currentSource = null;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      cleanupSource();
      setStatus('reconnecting');
      const delay =
        BACKOFF_STEPS_MS[Math.min(attempt, BACKOFF_STEPS_MS.length - 1)] ?? 30000;
      attempt += 1;
      retryTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };

    const handleInvalidation = (event: SseEventPayload) => {
      switch (event.type) {
        case 'job.updated':
          void queryClient.invalidateQueries({ queryKey: ['jobs'] });
          void queryClient.invalidateQueries({ queryKey: ['job-history'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['machines'] });
          void queryClient.invalidateQueries({ queryKey: ['production-logs'] });
          void queryClient.invalidateQueries({ queryKey: ['reports'] });
          break;
        case 'machine.updated':
          void queryClient.invalidateQueries({ queryKey: ['machines'] });
          void queryClient.invalidateQueries({ queryKey: ['fleet-summary'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['timeline'] });
          void queryClient.invalidateQueries({ queryKey: ['production-logs'] });
          break;
        case 'timeline.updated':
          void queryClient.invalidateQueries({ queryKey: ['timeline'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['production-logs'] });
          void queryClient.invalidateQueries({ queryKey: ['jobs'] });
          void queryClient.invalidateQueries({ queryKey: ['job-history'] });
          void queryClient.invalidateQueries({ queryKey: ['reports'] });
          break;
        case 'alert.updated':
          void queryClient.invalidateQueries({ queryKey: ['alerts'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['inventory-alerts'] });
          break;
        case 'attendance.updated':
          void queryClient.invalidateQueries({ queryKey: ['attendance'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['reports'] });
          break;
        case 'permissions.updated':
          void queryClient.invalidateQueries({ queryKey: ['settings'] });
          void refreshMeRef.current().catch(() => {});
          break;
      }
    };

    const connect = async () => {
      if (cancelled) return;
      try {
        const { ticket } = await apiClient.post<SseTicketResponse>(
          '/api/events/ticket',
        );
        if (cancelled) return;

        const apiUrl = resolveApiBaseUrl();
        const es = new EventSource(
          `${apiUrl}/api/events?ticket=${encodeURIComponent(ticket)}`,
        );
        currentSource = es;

        es.onopen = () => {
          if (cancelled) {
            es.close();
            return;
          }
          attempt = 0;
          setStatus('connected');
        };

        es.onmessage = (msg) => {
          if (cancelled || !msg.data) return;
          try {
            const payload = JSON.parse(String(msg.data)) as SseEventPayload;
            if (payload && typeof payload.type === 'string') {
              handleInvalidation(payload);
            }
          } catch {
            // Ignore malformed comments/chunks
          }
        };

        es.onerror = () => {
          // Mandatory lifecycle: immediately close consumed-ticket EventSource & backoff
          es.close();
          if (currentSource === es) {
            currentSource = null;
          }
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      cleanupSource();
      setStatus('disconnected');
    };
  }, [isAuthenticated, queryClient]);

  return status;
}
