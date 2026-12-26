import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MessageSquarePlus, Send } from 'lucide-react';
import {
  DEFAULT_FACTORY_TIMEZONE,
  getLocalDateTimeParts,
} from '@cnc/shared';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type {
  MachineWithRelations,
  ProductionLogAnalyticsResponse,
  ProductionLogRowDto,
  ProductionLogsResponse,
  ShiftDto,
  ShiftHandoffNoteWithRelations,
} from '../lib/types';

function todayIst(): string {
  return getLocalDateTimeParts(new Date(), DEFAULT_FACTORY_TIMEZONE).localDate;
}

export function ProductionLogPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();
  const canHandoff = can('shift_handoff_log');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [machineFilter, setMachineFilter] = useState('');
  const [analyticsMachineId, setAnalyticsMachineId] = useState('');

  // Handoff note composer state
  const [handoffShiftId, setHandoffShiftId] = useState('');
  const [handoffNote, setHandoffNote] = useState('');

  const machinesQuery = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiClient.get<MachineWithRelations[]>('/api/machines'),
    enabled: can('machine_monitor'),
  });

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts'],
    queryFn: () => apiClient.get<ShiftDto[]>('/api/attendance/shifts'),
  });

  useEffect(() => {
    if (!analyticsMachineId && (machinesQuery.data?.length ?? 0) > 0) {
      setAnalyticsMachineId(machinesQuery.data?.[0]?.id ?? '');
    }
  }, [analyticsMachineId, machinesQuery.data]);

  useEffect(() => {
    if (!handoffShiftId && (shiftsQuery.data?.length ?? 0) > 0) {
      setHandoffShiftId(shiftsQuery.data?.[0]?.id ?? '');
    }
  }, [handoffShiftId, shiftsQuery.data]);

  const logsQuery = useQuery({
    queryKey: ['production-logs', machineFilter, fromDate, toDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (machineFilter) params.set('machineId', machineFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const qs = params.toString();
      return apiClient.get<ProductionLogsResponse>(
        `/api/production-logs${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const analyticsQuery = useQuery({
    queryKey: ['production-logs', 'analytics', analyticsMachineId],
    queryFn: () =>
      apiClient.get<ProductionLogAnalyticsResponse>(
        `/api/production-logs/analytics${analyticsMachineId ? `?machineId=${analyticsMachineId}` : ''}`,
      ),
  });

  const handoffQuery = useQuery({
    queryKey: ['production-logs', 'handoff-notes', analyticsMachineId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (analyticsMachineId) params.set('machineId', analyticsMachineId);
      const qs = params.toString();
      return apiClient.get<ShiftHandoffNoteWithRelations[]>(
        `/api/production-logs/handoff-notes${qs ? `?${qs}` : ''}`,
      );
    },
    enabled: canHandoff,
  });

  const postNoteMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/api/production-logs/handoff-note', {
        machineId: analyticsMachineId || null,
        shiftId: handoffShiftId,
        shiftDate: todayIst(),
        note: handoffNote.trim(),
      }),
    onSuccess: () => {
      pushToast('success', 'Shift handoff note saved.');
      setHandoffNote('');
      void queryClient.invalidateQueries({
        queryKey: ['production-logs', 'handoff-notes'],
      });
    },
    onError: (err) => {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Failed to post handoff note.',
      );
    },
  });

  // Group rows by machineId + shiftDate so Machine ID and Date span shift sub-rows cleanly
  const groupedRows = useMemo(() => {
    const groups: Array<{
      key: string;
      machineCode: string;
      shiftDate: string;
      subRows: ProductionLogRowDto[];
    }> = [];
    const map = new Map<string, (typeof groups)[number]>();
    for (const row of logsQuery.data?.rows ?? []) {
      const key = `${row.machineId}__${row.shiftDate}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          machineCode: row.machineCode,
          shiftDate: row.shiftDate,
          subRows: [],
        };
        map.set(key, g);
        groups.push(g);
      }
      g.subRows.push(row);
    }
    return groups;
  }, [logsQuery.data?.rows]);

  return (
    <div className="space-y-5">
      <div>
        <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
          Analytics &amp; Logs // Shift Audit
        </div>
        <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
          Production Log
        </h1>
      </div>

      {/* Filters */}
      <TerminalPanel className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <select
            aria-label="Filter by machine"
            value={machineFilter}
            onChange={(e) => setMachineFilter(e.target.value)}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          >
            <option value="">All Machines</option>
            {(machinesQuery.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.machineCode} — {m.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
        </div>
      </TerminalPanel>

      {/* Grouped Per-Machine Shift Log Table */}
      <TerminalPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#292929]/60 text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                <th className="px-3 py-3">Machine ID</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Active Part</th>
                <th className="px-3 py-3">Total</th>
                <th className="px-3 py-3">Cycle Time</th>
                <th className="px-3 py-3">Operator</th>
                <th className="px-3 py-3">Daily Target</th>
                <th className="px-3 py-3">Efficiency</th>
                <th className="px-3 py-3">H1-H8 Tracker</th>
              </tr>
            </thead>
            <tbody>
              {logsQuery.isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#A1A1A1]">
                    Loading production logs...
                  </td>
                </tr>
              ) : groupedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[#A1A1A1]">
                    No production log entries found for the selected filter.
                  </td>
                </tr>
              ) : (
                groupedRows.map((group) =>
                  group.subRows.map((row, idx) => (
                    <tr
                      key={`${group.key}:${row.shiftId}`}
                      className="border-b border-[#333333]/60 hover:bg-[#292929]/30"
                    >
                      {idx === 0 && (
                        <>
                          <td
                            rowSpan={group.subRows.length}
                            className="border-r border-[#333333]/60 bg-[#151515]/50 px-3 py-3 align-top font-bold text-[#FF6600]"
                          >
                            {group.machineCode}
                          </td>
                          <td
                            rowSpan={group.subRows.length}
                            className="border-r border-[#333333]/60 bg-[#151515]/50 px-3 py-3 align-top tabular-nums text-[#A1A1A1]"
                          >
                            {group.shiftDate}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white">
                          {row.shiftName}
                        </div>
                        <StatusPill status={row.status} className="mt-1" />
                      </td>
                      <td className="px-3 py-2.5 text-white">
                        {row.activePart ?? (
                          <span className="text-[#A1A1A1]">STANDBY / IDLE</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <span className="font-bold text-[#34D399]">
                          {row.totalGood}
                        </span>
                        {row.totalScrap > 0 && (
                          <span className="ml-1 text-[10px] text-[#F87171]">
                            / {row.totalScrap} scrap
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-[#22D3EE]">
                        {row.cycleTimeMinutes !== null
                          ? `${row.cycleTimeMinutes}m`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-white">
                        {row.operatorName ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-[#A1A1A1]">
                        {row.dailyTarget}
                        <span className="ml-1 text-[10px]">
                          (sh: {row.shiftTarget})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <span
                          className={`font-bold ${
                            row.efficiency >= 90
                              ? 'text-[#34D399]'
                              : row.efficiency >= 60
                                ? 'text-[#22D3EE]'
                                : 'text-[#FF6600]'
                          }`}
                        >
                          {row.efficiency}%
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="grid min-w-[200px] grid-cols-8 gap-1">
                          {row.hourlyBuckets.map((val, bIdx) => (
                            <div
                              key={bIdx}
                              title={`H${bIdx + 1}: ${val} parts`}
                              className={`flex h-7 items-center justify-center border text-[10px] tabular-nums ${
                                val > 0
                                  ? 'border-[#22D3EE]/50 bg-[#22D3EE]/15 text-[#22D3EE]'
                                  : 'border-[#333333] bg-[#292929] text-[#A1A1A1]/60'
                              }`}
                            >
                              {val}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )),
                )
              )}
            </tbody>
          </table>
        </div>
      </TerminalPanel>

      {/* Machine Analytics Panel */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#22D3EE]">
              Telemetry Breakdown
            </div>
            <h2 className="text-lg font-bold uppercase tracking-wider text-white">
              Machine Analytics Panel
            </h2>
          </div>
          <select
            aria-label="Analytics machine picker"
            value={analyticsMachineId}
            onChange={(e) => setAnalyticsMachineId(e.target.value)}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none sm:w-64"
          >
            <option value="">All Machines</option>
            {(machinesQuery.data ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.machineCode} — {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Shift Comparison BarChart */}
          <TerminalPanel className="p-4" brackets>
            <div className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
              Shift Comparison (Good vs Scrap)
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analyticsQuery.data?.shiftComparison ?? []}>
                  <CartesianGrid stroke="#333333" strokeDasharray="3 3" />
                  <XAxis dataKey="shiftName" stroke="#A1A1A1" fontSize={11} />
                  <YAxis stroke="#A1A1A1" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1C1C1C',
                      border: '1px solid #333333',
                      color: '#FFFFFF',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="goodParts" name="Good Parts" fill="#34D399" />
                  <Bar dataKey="scrapParts" name="Scrap Parts" fill="#F87171" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </TerminalPanel>

          {/* Hourly Breakdown ComposedChart */}
          <TerminalPanel className="p-4" brackets>
            <div className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
              Hourly Breakdown (H1–H8 Output &amp; Downtime)
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analyticsQuery.data?.hourlyBreakdown ?? []}>
                  <CartesianGrid stroke="#333333" strokeDasharray="3 3" />
                  <XAxis dataKey="hour" stroke="#A1A1A1" fontSize={11} />
                  <YAxis stroke="#A1A1A1" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1C1C1C',
                      border: '1px solid #333333',
                      color: '#FFFFFF',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="goodParts" name="Good Parts" fill="#22D3EE" />
                  <Line
                    type="monotone"
                    dataKey="downtimeMinutes"
                    name="Downtime (min)"
                    stroke="#FF6600"
                    strokeWidth={2}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </TerminalPanel>
        </div>

        {/* Operator Handoff Notes */}
        {canHandoff && (
          <TerminalPanel className="p-5">
            <div className="mb-3 flex items-center gap-2">
              <MessageSquarePlus className="h-4 w-4 text-[#FF6600]" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Operator Handoff Notes
              </h3>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!handoffNote.trim() || !handoffShiftId) return;
                postNoteMutation.mutate();
              }}
              className="mb-4 flex flex-col gap-2 sm:flex-row"
            >
              <select
                aria-label="Handoff note shift"
                value={handoffShiftId}
                onChange={(e) => setHandoffShiftId(e.target.value)}
                className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white sm:w-44"
              >
                {(shiftsQuery.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={handoffNote}
                onChange={(e) => setHandoffNote(e.target.value)}
                placeholder="Write shift handoff note for incoming operator..."
                className="min-h-[44px] flex-1 border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!handoffNote.trim() || postNoteMutation.isPending}
                className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Post Note
              </button>
            </form>

            {(handoffQuery.data?.length ?? 0) === 0 ? (
              <div className="border border-dashed border-[#333333] p-5 text-center text-xs text-[#A1A1A1]">
                No shift handoff notes recorded for this machine.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {handoffQuery.data?.map((n) => (
                  <li
                    key={n.id}
                    className="border border-[#333333] bg-[#292929]/40 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                      <span>
                        <strong className="text-white">{n.authorName}</strong> ·{' '}
                        <span className="text-[#FF6600]">{n.shift.name}</span>
                        {n.machine ? ` · ${n.machine.machineCode}` : ''}
                      </span>
                      <span>{n.shiftDate}</span>
                    </div>
                    <p className="mt-1.5 text-white">{n.note}</p>
                  </li>
                ))}
              </ul>
            )}
          </TerminalPanel>
        )}
      </div>
    </div>
  );
}
