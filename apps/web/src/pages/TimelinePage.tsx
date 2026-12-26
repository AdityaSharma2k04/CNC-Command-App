import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Save, Wrench } from 'lucide-react';
import {
  DEFAULT_FACTORY_TIMEZONE,
  getLocalDateTimeParts,
  getShiftHourHeaders,
  type LogType,
  type ShiftDto,
  type TimelineMode,
} from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import type { TimelineResponse, TimelineRowDto } from '../lib/types';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';

const MODES: Array<{ mode: TimelineMode; logType: LogType; label: string }> = [
  { mode: 'PRODUCTION', logType: 'production', label: 'PRODUCTION' },
  { mode: 'SETUP LOGGING', logType: 'setup', label: 'SETUP LOGGING' },
  { mode: 'STANDBY', logType: 'downtime', label: 'STANDBY' },
];

interface CellDraft {
  goodParts: number;
  scrapParts: number;
  scrapReason: string;
  downtimeMinutes: number;
  downtimeReason: string;
  notes: string;
}

function getBucketRangeLabel(hourLabel: string): string {
  const [hStr, mStr] = hourLabel.split(':');
  const startH = Number(hStr);
  const endH = (startH + 1) % 24;
  return `${hourLabel}–${String(endH).padStart(2, '0')}:${mStr}`;
}

function makeCellKey(
  shiftDate: string,
  shiftId: string,
  logType: LogType,
  machineId: string,
  hourBucket: number,
): string {
  return `${shiftDate}:${shiftId}:${logType}:${machineId}:${hourBucket}`;
}

function extractServerCell(
  row: TimelineRowDto,
  hourBucket: number,
  logType: LogType,
): CellDraft {
  const bucket = row.buckets.find((b) => b.hourBucket === hourBucket);
  const matching = (bucket?.logs ?? []).filter((l) => l.logType === logType);
  if (matching.length === 0) {
    return {
      goodParts: 0,
      scrapParts: 0,
      scrapReason: '',
      downtimeMinutes: 0,
      downtimeReason: '',
      notes: '',
    };
  }
  const preferred =
    (row.machine.currentJobId
      ? matching.find((l) => l.jobId === row.machine.currentJobId)
      : undefined) ?? matching[0];

  return {
    goodParts: preferred.goodParts,
    scrapParts: preferred.scrapParts,
    scrapReason: preferred.scrapReason ?? '',
    downtimeMinutes: preferred.downtimeMinutes,
    downtimeReason: preferred.downtimeReason ?? '',
    notes: preferred.notes ?? '',
  };
}

export function TimelinePage() {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const defaultToday = useMemo(
    () => getLocalDateTimeParts(new Date(), DEFAULT_FACTORY_TIMEZONE).localDate,
    [],
  );

  const [selectedDate, setSelectedDate] = useState(defaultToday);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [activeMode, setActiveMode] = useState<TimelineMode>('PRODUCTION');
  // Unsaved local edits keyed separately so SSE refetches NEVER clobber them
  const [dirtyCells, setDirtyCells] = useState<Record<string, CellDraft>>({});
  const [detailTarget, setDetailTarget] = useState<{
    machineId: string;
    machineCode: string;
    hourBucket: number;
    label: string;
    draft: CellDraft;
  } | null>(null);

  const activeLogType: LogType =
    MODES.find((m) => m.mode === activeMode)?.logType ?? 'production';

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts'],
    queryFn: () => apiClient.get<ShiftDto[]>('/api/attendance/shifts'),
  });

  const activeShifts = useMemo(
    () => (shiftsQuery.data ?? []).filter((s) => s.status === 'active'),
    [shiftsQuery.data],
  );

  const timelineQuery = useQuery({
    queryKey: ['timeline', selectedDate, selectedShiftId || 'auto'],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('date', selectedDate);
      if (selectedShiftId) params.set('shiftId', selectedShiftId);
      return apiClient.get<TimelineResponse>(`/api/timeline?${params.toString()}`);
    },
  });

  const activeShift =
    activeShifts.find((s) => s.id === selectedShiftId) ??
    timelineQuery.data?.shift ??
    null;

  const hourHeaders = useMemo(() => {
    if (activeShift) {
      return getShiftHourHeaders(activeShift.startTime);
    }
    return timelineQuery.data?.hourHeaders ?? [];
  }, [activeShift, timelineQuery.data?.hourHeaders]);

  const effectiveShiftId = activeShift?.id ?? '';

  const setupToggleMutation = useMutation({
    mutationFn: (machineId: string) =>
      apiClient.post(`/api/machines/${machineId}/setup-toggle`),
    onSuccess: () => {
      notify('Machine setup state updated.', 'info');
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to toggle setup mode.',
        'error',
      );
    },
  });

  const saveRowMutation = useMutation({
    mutationFn: async (row: TimelineRowDto) => {
      if (!effectiveShiftId) {
        throw new Error('No shift selected.');
      }
      const entries: Array<{
        hourBucket: number;
        goodParts: number;
        scrapParts: number;
        scrapReason: string | null;
        downtimeMinutes: number;
        downtimeReason: string | null;
        notes: string | null;
      }> = [];

      const clearedKeys: string[] = [];
      for (let bucket = 0; bucket < 8; bucket += 1) {
        const key = makeCellKey(
          selectedDate,
          effectiveShiftId,
          activeLogType,
          row.machine.id,
          bucket,
        );
        const draft = dirtyCells[key];
        if (draft) {
          entries.push({
            hourBucket: bucket,
            goodParts: draft.goodParts,
            scrapParts: draft.scrapParts,
            scrapReason: draft.scrapReason.trim() || null,
            downtimeMinutes: draft.downtimeMinutes,
            downtimeReason: draft.downtimeReason.trim() || null,
            notes: draft.notes.trim() || null,
          });
          clearedKeys.push(key);
        }
      }

      if (entries.length === 0) {
        return { skipped: true, clearedKeys: [] as string[] };
      }

      await apiClient.post('/api/timeline/save-row', {
        machineId: row.machine.id,
        jobId: row.machine.currentJobId ?? undefined,
        shiftId: effectiveShiftId,
        shiftDate: selectedDate,
        mode: activeMode,
        entries,
      });

      return { skipped: false, clearedKeys };
    },
    onSuccess: (res, row) => {
      if (res.skipped) return;
      setDirtyCells((prev) => {
        const next = { ...prev };
        for (const k of res.clearedKeys) {
          delete next[k];
        }
        return next;
      });
      notify(`Saved ${row.machine.machineCode} (${activeMode}).`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to save timeline row.',
        'error',
      );
    },
  });

  const rows = timelineQuery.data?.rows ?? [];
  const runningCount = rows.filter((r) => r.machine.status === 'running').length;
  const setupCount = rows.filter((r) => r.machine.status === 'setup').length;
  const idleCount = rows.filter((r) => r.machine.status === 'idle').length;

  const updateCell = (
    row: TimelineRowDto,
    hourBucket: number,
    patch: Partial<CellDraft>,
  ) => {
    if (!effectiveShiftId) return;
    const key = makeCellKey(
      selectedDate,
      effectiveShiftId,
      activeLogType,
      row.machine.id,
      hourBucket,
    );
    setDirtyCells((prev) => {
      const base =
        prev[key] ?? extractServerCell(row, hourBucket, activeLogType);
      return {
        ...prev,
        [key]: { ...base, ...patch },
      };
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
          OPERATIONS // KINETIC H1–H8 LOGGING
        </div>
        <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
          Timeline View
        </h1>
      </div>

      {/* Controls & Summary Strip */}
      <TerminalPanel brackets className="space-y-4 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Shift Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-[42px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Shift Window
              </label>
              <select
                value={effectiveShiftId}
                onChange={(e) => setSelectedShiftId(e.target.value)}
                className="min-h-[42px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              >
                {activeShifts.map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.name} ({shift.startTime}–{shift.endTime})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Logging Mode
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MODES.map((m) => {
                  const active = activeMode === m.mode;
                  return (
                    <button
                      key={m.mode}
                      type="button"
                      onClick={() => setActiveMode(m.mode)}
                      className={`min-h-[42px] border px-3 text-[11px] font-semibold uppercase tracking-[0.12em] ${
                        active
                          ? 'border-[#FF6600] bg-[#FF6600]/15 text-[#FF6600]'
                          : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-[#333333] pt-3 xl:border-t-0 xl:pt-0">
            <div className="border border-[#333333] bg-[#151515] px-3 py-1.5 text-[10px] uppercase tracking-[0.14em]">
              <span className="text-[#34D399]">RUN {runningCount}</span> ·{' '}
              <span className="text-[#FF6600]">SETUP {setupCount}</span> ·{' '}
              <span className="text-[#A1A1A1]">IDLE {idleCount}</span>
            </div>
            <div className="border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-3 py-1.5 text-right">
              <div className="text-[9px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                TOTAL EFFICIENCY
              </div>
              <div className="text-sm font-bold tabular-nums text-[#22D3EE]">
                {(timelineQuery.data?.qualityYield ?? 100).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      </TerminalPanel>

      {/* Hourly Production Grid */}
      <TerminalPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#151515] text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                <th className="w-52 px-3 py-3">Machine / Active Job</th>
                <th className="w-24 px-2 py-3 text-center">Setup</th>
                {hourHeaders.map((h) => (
                  <th key={h.bucket} className="px-1.5 py-3 text-center">
                    <div className="font-bold text-white">{h.code}</div>
                    <div className="text-[9px] font-normal text-[#A1A1A1]">
                      {getBucketRangeLabel(h.hourLabel)}
                    </div>
                  </th>
                ))}
                <th className="w-20 px-2 py-3 text-center">Total</th>
                <th className="w-24 px-3 py-3 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#333333]">
              {timelineQuery.isLoading ? (
                <tr>
                  <td
                    colSpan={12}
                    className="py-10 text-center text-xs uppercase tracking-[0.18em] text-[#A1A1A1]"
                  >
                    LOADING SHIFT GRID...
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const rowDirtyKeys = Array.from({ length: 8 }, (_, b) =>
                    makeCellKey(
                      selectedDate,
                      effectiveShiftId,
                      activeLogType,
                      row.machine.id,
                      b,
                    ),
                  ).filter((k) => Boolean(dirtyCells[k]));
                  const isRowDirty = rowDirtyKeys.length > 0;

                  const rowTotal = Array.from({ length: 8 }, (_, b) => {
                    const key = makeCellKey(
                      selectedDate,
                      effectiveShiftId,
                      activeLogType,
                      row.machine.id,
                      b,
                    );
                    const val =
                      dirtyCells[key] ??
                      extractServerCell(row, b, activeLogType);
                    return activeMode === 'PRODUCTION'
                      ? val.goodParts
                      : val.downtimeMinutes;
                  }).reduce((s, v) => s + v, 0);

                  return (
                    <tr key={row.machine.id} className="hover:bg-[#292929]/25">
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">
                            {row.machine.machineCode}
                          </span>
                          <StatusPill status={row.machine.status} />
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[#A1A1A1]">
                          {row.machine.currentJob
                            ? `${row.machine.currentJob.jobNumber} · ${row.machine.currentJob.part.name}`
                            : 'IDLE (J-IDLE on standby)'}
                        </div>
                      </td>

                      <td className="px-2 py-3 text-center align-middle">
                        <button
                          type="button"
                          onClick={() => setupToggleMutation.mutate(row.machine.id)}
                          disabled={setupToggleMutation.isPending}
                          className={`inline-flex min-h-[40px] items-center gap-1 border px-2 text-[10px] font-semibold uppercase tracking-[0.12em] ${
                            row.machine.status === 'setup'
                              ? 'border-[#FF6600] bg-[#FF6600]/20 text-[#FF6600]'
                              : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                          }`}
                        >
                          <Wrench className="h-3 w-3" />
                          {row.machine.status === 'setup' ? 'ON' : 'OFF'}
                        </button>
                      </td>

                      {Array.from({ length: 8 }, (_, bucket) => {
                        const key = makeCellKey(
                          selectedDate,
                          effectiveShiftId,
                          activeLogType,
                          row.machine.id,
                          bucket,
                        );
                        const isCellDirty = Boolean(dirtyCells[key]);
                        const cell =
                          dirtyCells[key] ??
                          extractServerCell(row, bucket, activeLogType);
                        const header = hourHeaders[bucket];

                        return (
                          <td key={bucket} className="px-1 py-2 align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                aria-label={`${row.machine.machineCode} H${bucket + 1} good parts`}
                                value={cell.goodParts}
                                onChange={(e) => {
                                  const nextVal = Math.max(
                                    0,
                                    Math.round(Number(e.target.value) || 0),
                                  );
                                  updateCell(row, bucket, { goodParts: nextVal });
                                }}
                                className={`min-h-[44px] w-full min-w-[64px] border bg-[#292929] px-1.5 text-center text-sm font-semibold tabular-nums text-white focus:border-[#FF6600] focus:outline-none ${
                                  isCellDirty
                                    ? 'border-[#FF6600]'
                                    : 'border-[#333333]'
                                }`}
                              />
                              <button
                                type="button"
                                aria-label={`Edit details for ${row.machine.machineCode} H${bucket + 1}`}
                                onClick={() =>
                                  setDetailTarget({
                                    machineId: row.machine.id,
                                    machineCode: row.machine.machineCode,
                                    hourBucket: bucket,
                                    label: header
                                      ? `${header.code} (${getBucketRangeLabel(header.hourLabel)})`
                                      : `H${bucket + 1}`,
                                    draft: { ...cell },
                                  })
                                }
                                className="flex w-full items-center justify-center gap-1 border border-[#333333] bg-[#151515] py-0.5 text-[9px] text-[#A1A1A1] hover:border-[#FF6600] hover:text-white"
                              >
                                {cell.scrapParts > 0 && (
                                  <span className="text-[#F87171]">
                                    S:{cell.scrapParts}
                                  </span>
                                )}
                                {cell.downtimeMinutes > 0 && (
                                  <span className="text-[#FF6600]">
                                    D:{cell.downtimeMinutes}m
                                  </span>
                                )}
                                {cell.scrapParts === 0 &&
                                  cell.downtimeMinutes === 0 && (
                                    <MoreHorizontal className="h-3 w-3" />
                                  )}
                              </button>
                            </div>
                          </td>
                        );
                      })}

                      <td className="px-2 py-3 text-center align-middle font-bold tabular-nums text-[#22D3EE]">
                        {activeMode === 'PRODUCTION' ? rowTotal : `${rowTotal}m`}
                      </td>

                      <td className="px-3 py-3 text-center align-middle">
                        <button
                          type="button"
                          disabled={!isRowDirty || saveRowMutation.isPending}
                          onClick={() => saveRowMutation.mutate(row)}
                          className={`inline-flex min-h-[40px] items-center justify-center gap-1 px-3 text-[10px] font-bold uppercase tracking-[0.14em] transition-colors disabled:opacity-40 ${
                            isRowDirty
                              ? 'bg-[#FF6600] text-white hover:bg-[#FF6600]/90'
                              : 'border border-[#333333] bg-[#292929] text-[#A1A1A1]'
                          }`}
                        >
                          <Save className="h-3.5 w-3.5" />
                          SAVE
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </TerminalPanel>

      {/* Cell Detail Modal (scrap, downtime, notes) */}
      <Modal
        open={detailTarget !== null}
        title={`${detailTarget?.machineCode ?? ''} — ${detailTarget?.label ?? ''}`}
        subtitle={`${activeMode} // BUCKET DETAILS`}
        onClose={() => setDetailTarget(null)}
        maxWidthClass="max-w-md"
      >
        {detailTarget && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                  Good Parts
                </label>
                <input
                  type="number"
                  min={0}
                  value={detailTarget.draft.goodParts}
                  onChange={(e) =>
                    setDetailTarget({
                      ...detailTarget,
                      draft: {
                        ...detailTarget.draft,
                        goodParts: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                  Scrap Parts
                </label>
                <input
                  type="number"
                  min={0}
                  value={detailTarget.draft.scrapParts}
                  onChange={(e) =>
                    setDetailTarget({
                      ...detailTarget,
                      draft: {
                        ...detailTarget.draft,
                        scrapParts: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Scrap Reason
              </label>
              <input
                type="text"
                value={detailTarget.draft.scrapReason}
                onChange={(e) =>
                  setDetailTarget({
                    ...detailTarget,
                    draft: { ...detailTarget.draft, scrapReason: e.target.value },
                  })
                }
                placeholder="e.g. Thermal drift"
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Downtime Minutes (0–60)
              </label>
              <input
                type="number"
                min={0}
                max={60}
                value={detailTarget.draft.downtimeMinutes}
                onChange={(e) =>
                  setDetailTarget({
                    ...detailTarget,
                    draft: {
                      ...detailTarget.draft,
                      downtimeMinutes: Math.min(
                        60,
                        Math.max(0, Math.round(Number(e.target.value) || 0)),
                      ),
                    },
                  })
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tabular-nums text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Downtime Reason
              </label>
              <input
                type="text"
                value={detailTarget.draft.downtimeReason}
                onChange={(e) =>
                  setDetailTarget({
                    ...detailTarget,
                    draft: { ...detailTarget.draft, downtimeReason: e.target.value },
                  })
                }
                placeholder="e.g. Tool change, No material"
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Notes
              </label>
              <textarea
                rows={2}
                value={detailTarget.draft.notes}
                onChange={(e) =>
                  setDetailTarget({
                    ...detailTarget,
                    draft: { ...detailTarget.draft, notes: e.target.value },
                  })
                }
                className="w-full border border-[#333333] bg-[#292929] p-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="min-h-[42px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#A1A1A1] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetRow = rows.find(
                    (r) => r.machine.id === detailTarget.machineId,
                  );
                  if (targetRow) {
                    updateCell(
                      targetRow,
                      detailTarget.hourBucket,
                      detailTarget.draft,
                    );
                  }
                  setDetailTarget(null);
                }}
                className="min-h-[42px] bg-[#FF6600] px-5 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
              >
                Apply to Row
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
