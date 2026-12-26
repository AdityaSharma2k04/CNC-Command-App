import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import {
  DEFAULT_FACTORY_TIMEZONE,
  addDaysToIsoDate,
  getLocalDateTimeParts,
} from '@cnc/shared';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import { buildCsv, downloadTextFile } from '../lib/csv';
import type {
  MonthlyReportResponse,
  ShiftComparisonResponse,
} from '../lib/types';

function getMonthBounds(monthStr: string): { from: string; to: string } {
  const [yStr, mStr] = monthStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${monthStr}-01`,
    to: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function formatMinutesAsHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function ReportsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const canShiftCompare = can('shift_comparative_analysis');

  const today = getLocalDateTimeParts(new Date(), DEFAULT_FACTORY_TIMEZONE).localDate;
  const [fromDate, setFromDate] = useState(() => addDaysToIsoDate(today, -30));
  const [toDate, setToDate] = useState(today);
  const [monthValue, setMonthValue] = useState('');

  const monthlyQuery = useQuery({
    queryKey: ['reports', 'monthly', fromDate, toDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      return apiClient.get<MonthlyReportResponse>(
        `/api/reports/monthly?${params.toString()}`,
      );
    },
  });

  const shiftCompareQuery = useQuery({
    queryKey: ['reports', 'shift-comparison', fromDate, toDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      return apiClient.get<ShiftComparisonResponse>(
        `/api/reports/shift-comparison?${params.toString()}`,
      );
    },
    enabled: canShiftCompare,
  });

  const report = monthlyQuery.data;
  const kpis = report?.kpis;
  const totalProduced = (kpis?.goodParts ?? 0) + (kpis?.scrapParts ?? 0);
  const scrapRate =
    totalProduced > 0
      ? Math.round(((kpis?.scrapParts ?? 0) / totalProduced) * 1000) / 10
      : 0;

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      'Section',
      'Code/Name',
      'Produced/Good',
      'Scrap',
      'Target',
      'Efficiency %',
      'Quality Yield %',
      'Downtime/Duration (min)',
    ];
    const rows: Array<Array<unknown>> = [
      [
        'SUMMARY',
        `${report.from} to ${report.to}`,
        report.kpis.goodParts,
        report.kpis.scrapParts,
        '',
        report.kpis.targetAttainment,
        report.kpis.qualityYield,
        `OEE ${report.kpis.oeePercent}%`,
      ],
      ...report.machineBreakdown.map((m) => [
        'MACHINE',
        `${m.machineCode} - ${m.name}`,
        m.produced,
        m.scrap,
        m.target,
        m.efficiency,
        m.qualityYield,
        m.downtimeMinutes,
      ]),
      ...report.operatorAttendance.map((op) => [
        'ATTENDANCE',
        `${op.employeeCode} - ${op.fullName}`,
        op.shiftsLogged,
        '',
        '',
        '',
        '',
        op.totalMinutes,
      ]),
    ];
    const csv = buildCsv(headers, rows);
    downloadTextFile(`cnc-report-${report.from}-to-${report.to}.csv`, csv);
    pushToast('success', 'Operational report exported to CSV.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Analytics &amp; Logs // Executive Summary
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
            Operational Reports
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 no-print">
          <button
            type="button"
            disabled={!report}
            onClick={handleExportCsv}
            className="flex min-h-[44px] items-center gap-2 border border-[#FF6600]/40 bg-[#FF6600]/15 px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#FF6600] hover:bg-[#FF6600]/25 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export Report CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex min-h-[44px] items-center gap-2 border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white hover:border-[#FF6600]"
          >
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Date Range Controls */}
      <TerminalPanel className="p-4 no-print">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Quick Month
            </label>
            <input
              type="month"
              value={monthValue}
              onChange={(e) => {
                const v = e.target.value;
                setMonthValue(v);
                if (v) {
                  const bounds = getMonthBounds(v);
                  setFromDate(bounds.from);
                  setToDate(bounds.to);
                }
              }}
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setMonthValue('');
                setFromDate(e.target.value);
              }}
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setMonthValue('');
                setToDate(e.target.value);
              }}
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
        </div>
      </TerminalPanel>

      {/* KPI Tiles */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TerminalPanel className="p-4" brackets>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Total Good Parts
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#34D399]">
            {kpis?.goodParts ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-[#A1A1A1]">
            Range: {report?.from ?? fromDate} → {report?.to ?? toDate}
          </div>
        </TerminalPanel>

        <TerminalPanel className="p-4">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Scrap Rate
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#F87171]">
            {scrapRate.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#A1A1A1]">
            {kpis?.scrapParts ?? 0} scrap / {totalProduced} total
          </div>
        </TerminalPanel>

        <TerminalPanel className="p-4">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Target Attainment
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#22D3EE]">
            {(kpis?.targetAttainment ?? 0).toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#A1A1A1]">
            Quality Yield: {(kpis?.qualityYield ?? 100).toFixed(1)}%
          </div>
        </TerminalPanel>

        <TerminalPanel className="p-4" brackets>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Overall OEE
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-white">
            {(kpis?.oeePercent ?? 0).toFixed(1)}%
          </div>
          <div className="mt-2 space-y-1.5 text-[10px]">
            {[
              { label: 'AVAIL', value: kpis?.availabilityPercent ?? 0, color: 'bg-[#FF6600]' },
              { label: 'PERF', value: kpis?.performancePercent ?? 0, color: 'bg-[#22D3EE]' },
              { label: 'QUAL', value: kpis?.qualityPercent ?? 0, color: 'bg-[#34D399]' },
            ].map((bar) => (
              <div key={bar.label} className="flex items-center gap-2">
                <span className="w-10 text-[#A1A1A1]">{bar.label}</span>
                <div className="h-1.5 flex-1 bg-[#292929]">
                  <div
                    className={`h-full ${bar.color}`}
                    style={{ width: `${Math.min(100, Math.max(0, bar.value))}%` }}
                  />
                </div>
                <span className="w-10 text-right tabular-nums text-white">
                  {bar.value.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </TerminalPanel>
      </div>

      {/* Charts Grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        <TerminalPanel className="p-4">
          <div className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Machine Produced vs Target
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report?.machineBreakdown ?? []}>
                <CartesianGrid stroke="#333333" strokeDasharray="3 3" />
                <XAxis dataKey="machineCode" stroke="#A1A1A1" fontSize={11} />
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
                <Bar dataKey="produced" name="Produced" fill="#34D399" />
                <Bar dataKey="target" name="Target" fill="#FF6600" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </TerminalPanel>

        <TerminalPanel className="p-4">
          <div className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Daily Yield Trend (%)
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={report?.dailyYieldTrend ?? []}>
                <CartesianGrid stroke="#333333" strokeDasharray="3 3" />
                <XAxis dataKey="date" stroke="#A1A1A1" fontSize={10} />
                <YAxis domain={[0, 100]} stroke="#A1A1A1" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1C1C1C',
                    border: '1px solid #333333',
                    color: '#FFFFFF',
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="qualityYield"
                  name="Quality Yield %"
                  stroke="#22D3EE"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#22D3EE' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </TerminalPanel>

        {canShiftCompare && (
          <TerminalPanel className="p-4 lg:col-span-2" brackets>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
                Shift Comparative Analysis
              </span>
              <span className="text-[10px] text-[#A1A1A1]">
                Admin / Restricted Analytics
              </span>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shiftCompareQuery.data?.shifts ?? []}>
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
                  <Bar dataKey="target" name="Target" fill="#FF6600" />
                  <Bar dataKey="scrapParts" name="Scrap" fill="#F87171" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </TerminalPanel>
        )}
      </div>

      {/* Machine Breakdown Table */}
      <TerminalPanel className="overflow-hidden">
        <div className="border-b border-[#333333] px-4 py-3 text-xs font-bold uppercase tracking-wider text-white">
          Machine Operational Breakdown
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#292929]/50 text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                <th className="px-4 py-2.5">Machine</th>
                <th className="px-4 py-2.5 text-right">Produced</th>
                <th className="px-4 py-2.5 text-right">Scrap</th>
                <th className="px-4 py-2.5 text-right">Target</th>
                <th className="px-4 py-2.5">Attainment</th>
                <th className="px-4 py-2.5 text-right">Yield</th>
                <th className="px-4 py-2.5 text-right">Downtime</th>
              </tr>
            </thead>
            <tbody>
              {(report?.machineBreakdown ?? []).map((m) => (
                <tr key={m.machineId} className="border-b border-[#333333]/60">
                  <td className="px-4 py-3">
                    <span className="font-bold text-[#FF6600]">{m.machineCode}</span>
                    <span className="ml-2 text-white">{m.name}</span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#34D399]">
                    {m.produced}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#F87171]">
                    {m.scrap}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#A1A1A1]">
                    {m.target}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex min-w-[140px] items-center gap-2">
                      <div className="h-2 flex-1 bg-[#292929]">
                        <div
                          className="h-full bg-[#22D3EE]"
                          style={{
                            width: `${Math.min(100, Math.max(0, m.efficiency))}%`,
                          }}
                        />
                      </div>
                      <span className="w-12 text-right tabular-nums text-white">
                        {m.efficiency.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#22D3EE]">
                    {m.qualityYield.toFixed(1)}%
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#A1A1A1]">
                    {m.downtimeMinutes} min
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TerminalPanel>

      {/* Operator Attendance Summary */}
      <TerminalPanel className="overflow-hidden">
        <div className="border-b border-[#333333] px-4 py-3 text-xs font-bold uppercase tracking-wider text-white">
          Operator Attendance Summary
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#292929]/50 text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Operator</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5 text-right">Shifts Logged</th>
                <th className="px-4 py-2.5 text-right">Total Hours</th>
              </tr>
            </thead>
            <tbody>
              {(report?.operatorAttendance.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#A1A1A1]">
                    No attendance records in selected date range.
                  </td>
                </tr>
              ) : (
                report?.operatorAttendance.map((op) => (
                  <tr key={op.employeeId} className="border-b border-[#333333]/60">
                    <td className="px-4 py-2.5 text-[#FF6600]">{op.employeeCode}</td>
                    <td className="px-4 py-2.5 font-semibold text-white">
                      {op.fullName}
                    </td>
                    <td className="px-4 py-2.5 text-[#A1A1A1]">{op.jobTitle}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white">
                      {op.shiftsLogged}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#22D3EE]">
                      {formatMinutesAsHours(op.totalMinutes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TerminalPanel>
    </div>
  );
}
