import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Cpu, Gauge, ShieldAlert, Target, TrendingUp } from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { apiClient } from '../lib/apiClient';
import type { DashboardResponse } from '../lib/types';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';

export function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiClient.get<DashboardResponse>('/api/dashboard'),
  });

  if (isLoading) {
    return (
      <div className="py-12 text-center text-xs uppercase tracking-[0.18em] text-[#A1A1A1]">
        LOADING WORKSHOP TELEMETRY...
      </div>
    );
  }

  if (error || !data) {
    return (
      <TerminalPanel className="border-[#F87171]/40 p-6">
        <div className="text-[11px] uppercase tracking-[0.18em] text-[#F87171]">
          TELEMETRY ERROR
        </div>
        <p className="mt-2 text-sm text-[#A1A1A1]">
          {error instanceof Error ? error.message : 'Unable to load dashboard data.'}
        </p>
      </TerminalPanel>
    );
  }

  const hasAlerts =
    data.alerts.maintenanceDue.length > 0 ||
    data.alerts.criticalFaults.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
            OPERATIONS // LIVE OVERVIEW
          </div>
          <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
            Shop Floor Dashboard
          </h1>
        </div>
        {data.activeShift && (
          <div className="border border-[#FF6600]/30 bg-[#FF6600]/10 px-3 py-1.5 text-[11px] uppercase tracking-[0.18em] text-[#FF6600]">
            {data.activeShift.name} ({data.activeShift.startTime}–{data.activeShift.endTime})
          </div>
        )}
      </div>

      {/* Top Orange SYSTEM ALERT Banner */}
      {hasAlerts && (
        <div
          role="region"
          aria-label="System Alerts"
          className="border border-[#FF6600]/50 bg-[#FF6600]/10 p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF6600]" />
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FF6600]">
                  SYSTEM ALERT
                </div>
                {data.alerts.maintenanceDue.map((m) => (
                  <div key={m.machineId} className="text-xs text-white">
                    <span className="font-semibold text-[#FF6600]">
                      [{m.machineCode}]
                    </span>{' '}
                    {m.name} —{' '}
                    {m.overdue
                      ? 'Preventive maintenance OVERDUE'
                      : 'Preventive maintenance due within 24 hours'}
                  </div>
                ))}
                {data.alerts.criticalFaults.map((f) => (
                  <div key={f.id} className="text-xs text-white">
                    <span className="font-semibold text-[#F87171]">
                      [CRITICAL]
                    </span>{' '}
                    {f.title} — {f.body}
                  </div>
                ))}
              </div>
            </div>
            <Link
              to="/machines"
              className="flex min-h-[36px] items-center gap-1.5 border border-[#FF6600]/50 bg-[#1C1C1C] px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#FF6600] hover:bg-[#FF6600] hover:text-white"
            >
              Inspect Fleet
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* 5 KPI Tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <TerminalPanel brackets className="p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            <span>Today&apos;s Output</span>
            <TrendingUp className="h-3.5 w-3.5 text-[#34D399]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-white">
            {data.kpis.goodParts}
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1A1]">
            Good parts •{' '}
            <span className="text-[#F87171]">{data.kpis.scrapParts} scrap</span>
          </div>
        </TerminalPanel>

        <TerminalPanel brackets className="p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            <span>Quality Yield</span>
            <ShieldAlert className="h-3.5 w-3.5 text-[#22D3EE]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#22D3EE]">
            {data.kpis.qualityYield.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1A1]">
            {data.kpis.totalParts} total logged
          </div>
        </TerminalPanel>

        <TerminalPanel brackets className="p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            <span>Target Attainment</span>
            <Target className="h-3.5 w-3.5 text-[#FF6600]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-white">
            {data.kpis.targetAttainment.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1A1]">
            Shift pace vs daily target
          </div>
        </TerminalPanel>

        <TerminalPanel brackets className="p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            <span>Live OEE</span>
            <Gauge className="h-3.5 w-3.5 text-[#34D399]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#34D399]">
            {data.kpis.oee.toFixed(1)}%
          </div>
          <div className="mt-1 text-[10px] uppercase tracking-[0.1em] text-[#A1A1A1]">
            A {data.kpis.availabilityPercent}% · P {data.kpis.performancePercent}% · Q {data.kpis.qualityPercent}%
          </div>
        </TerminalPanel>

        <TerminalPanel brackets className="p-4">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            <span>Active Machines</span>
            <Cpu className="h-3.5 w-3.5 text-[#34D399]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-white">
            {data.kpis.runningMachines}
            <span className="text-base text-[#A1A1A1]">
              /{data.kpis.totalMachines}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[#A1A1A1]">
            Running across floor
          </div>
        </TerminalPanel>
      </div>

      {/* Machine Fleet Grid */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-[#A1A1A1]">
            Machine Fleet Status ({data.fleet.length})
          </h2>
          <Link
            to="/machines"
            className="text-[11px] uppercase tracking-[0.14em] text-[#FF6600] hover:underline"
          >
            Manage Machines →
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {data.fleet.map((machine) => {
            const job = machine.activeJob;
            const pct =
              job && job.quantity > 0
                ? Math.min(100, Math.round((job.completedQuantity / job.quantity) * 100))
                : 0;

            const chartData = machine.hourlyOutput.map((qty, idx) => ({
              label: data.activeShift?.hourHeaders[idx]?.code ?? `H${idx + 1}`,
              qty,
            }));

            return (
              <TerminalPanel key={machine.id} brackets className="flex flex-col gap-4 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
                      {machine.displayLabel ?? machine.type}
                    </div>
                    <h3 className="text-lg font-bold tracking-wide text-white">
                      {machine.machineCode}
                    </h3>
                    <div className="text-xs text-[#A1A1A1]">{machine.name}</div>
                  </div>
                  <StatusPill status={machine.status} />
                </div>

                {machine.errorCode && (
                  <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
                    <span className="font-bold">{machine.errorCode}</span>:{' '}
                    {machine.errorMessage ?? 'Fault active'}
                  </div>
                )}

                <div className="space-y-1.5 border-t border-[#333333] pt-3 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#A1A1A1]">Active Job</span>
                    <span className="font-semibold text-white">
                      {job ? `${job.jobNumber} — ${job.partName}` : 'Unassigned'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#A1A1A1]">Operator</span>
                    <span className="text-white">
                      {machine.currentOperator?.fullName ?? 'None'}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    <span>Job Completion</span>
                    <span className="tabular-nums text-white">
                      {job ? `${job.completedQuantity} / ${job.quantity} (${pct}%)` : '—'}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#292929]">
                    <div
                      className="h-full bg-[#FF6600] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="border-t border-[#333333] pt-3">
                  <div className="mb-1 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                    Hourly Output (H1–H8)
                  </div>
                  <div className="h-[72px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height={72}>
                      <BarChart data={chartData}>
                        <Tooltip
                          cursor={{ fill: '#292929' }}
                          contentStyle={{
                            backgroundColor: '#1C1C1C',
                            border: '1px solid #333333',
                            fontSize: '11px',
                            color: '#FFFFFF',
                          }}
                        />
                        <Bar dataKey="qty" radius={[1, 1, 0, 0]}>
                          {chartData.map((entry, idx) => (
                            <Cell
                              key={`${machine.id}-${entry.label}-${idx}`}
                              fill={entry.qty > 0 ? '#22D3EE' : '#292929'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </TerminalPanel>
            );
          })}
        </div>
      </div>
    </div>
  );
}
