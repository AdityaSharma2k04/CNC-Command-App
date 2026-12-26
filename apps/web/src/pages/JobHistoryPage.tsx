import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MessageSquareText,
  Search,
  Trash2,
} from 'lucide-react';
import { DEFAULT_FACTORY_TIMEZONE, type JobStatus } from '@cnc/shared';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import { buildCsv, downloadTextFile } from '../lib/csv';
import type { JobHistoryResponse, JobWithRelations } from '../lib/types';

function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: DEFAULT_FACTORY_TIMEZONE,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

export function JobHistoryPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();
  const canDelete = can('job_scheduler');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [remarkTarget, setRemarkTarget] = useState<JobWithRelations | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<JobWithRelations | null>(null);
  const [exporting, setExporting] = useState(false);

  const historyQuery = useQuery({
    queryKey: ['job-history', search, statusFilter, fromDate, toDate, page, pageSize],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      return apiClient.get<JobHistoryResponse>(
        `/api/jobs/history?${params.toString()}`,
      );
    },
  });

  const remarkMutation = useMutation({
    mutationFn: ({ id, remarks }: { id: string; remarks: string | null }) =>
      apiClient.patch<JobWithRelations>(`/api/jobs/${id}/remarks`, { remarks }),
    onSuccess: () => {
      pushToast('success', 'Job remark updated.');
      setRemarkTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['job-history'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to update remark.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ ok: boolean }>(`/api/jobs/${id}`),
    onSuccess: () => {
      pushToast('success', 'Job deleted.');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['job-history'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['machines'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Delete failed.');
    },
  });

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      params.set('page', '1');
      params.set('pageSize', '100');
      const data = await apiClient.get<JobHistoryResponse>(
        `/api/jobs/history?${params.toString()}`,
      );

      const headers = [
        'Job Name',
        'Job Number',
        'Part Number',
        'Status',
        'Total Quantity',
        'Completed',
        'Scrap',
        'Job Start',
        'Completion',
        'Cycle Time (min)',
        'Operator',
        'Shifts',
        'Remarks',
      ];
      const rows = data.items.map((job) => [
        job.part.name,
        job.jobNumber,
        job.partNumberSnapshot,
        job.status,
        job.quantity,
        job.completedQuantity,
        job.scrapQuantity,
        job.startDate ?? '',
        job.completedDate ?? '',
        job.part.cycleTimeMinutes ?? '',
        job.operator?.fullName ?? '',
        job.shift?.name ?? '',
        job.remarks ?? '',
      ]);

      const csv = buildCsv(headers, rows);
      downloadTextFile(`job-history-${new Date().toISOString().slice(0, 10)}.csv`, csv);
      pushToast('success', `Exported ${data.items.length} jobs to CSV.`);
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const data = historyQuery.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const startIdx = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = total === 0 ? 0 : Math.min(page * pageSize, total);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Analytics &amp; Logs // Archive
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
            Job History
          </h1>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportCsv()}
          className="flex min-h-[44px] items-center justify-center gap-2 border border-[#FF6600]/40 bg-[#FF6600]/15 px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#FF6600] hover:bg-[#FF6600]/25 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting...' : 'Export CSV'}
        </button>
      </div>

      {/* Filters */}
      <TerminalPanel className="p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A1A1A1]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search part, job #, customer..."
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] pr-3 pl-9 text-xs text-white placeholder:text-[#A1A1A1]/60 focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as JobStatus | 'all');
              setPage(1);
            }}
            className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none md:col-span-2"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="in_progress">In Progress</option>
            <option value="on_hold">On Hold</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <div className="flex items-center gap-2 md:col-span-3">
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
              From
            </span>
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] flex-1 border border-[#333333] bg-[#292929] px-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 md:col-span-3">
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
              To
            </span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] flex-1 border border-[#333333] bg-[#292929] px-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
        </div>
      </TerminalPanel>

      {/* Table */}
      <TerminalPanel className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#292929]/60 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                <th className="px-3 py-3">Job Name</th>
                <th className="px-3 py-3">Total Quantity</th>
                <th className="px-3 py-3">Job Start</th>
                <th className="px-3 py-3">Completion</th>
                <th className="px-3 py-3">Cycle Time</th>
                <th className="px-3 py-3">Operator</th>
                <th className="px-3 py-3">Shifts</th>
                <th className="px-3 py-3">Remarks</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {historyQuery.isLoading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[#A1A1A1]">
                    Loading job history...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[#A1A1A1]">
                    No jobs match the current filters.
                  </td>
                </tr>
              ) : (
                items.map((job) => (
                  <tr
                    key={job.id}
                    className="border-b border-[#333333]/60 hover:bg-[#292929]/40"
                  >
                    <td className="px-3 py-3">
                      <div className="font-bold text-white">{job.part.name}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[10px] text-[#A1A1A1]">
                        <span className="text-[#FF6600]">{job.jobNumber}</span>
                        <span>{job.partNumberSnapshot}</span>
                        <StatusPill status={job.status} />
                      </div>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      <div className="font-bold text-white">{job.quantity}</div>
                      <div className="text-[10px] text-[#34D399]">
                        {job.completedQuantity} ok
                        {job.scrapQuantity > 0 && (
                          <span className="ml-1 text-[#F87171]">
                            / {job.scrapQuantity} scrap
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#A1A1A1]">
                      {formatIstDate(job.startDate)}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#A1A1A1]">
                      {formatIstDate(job.completedDate)}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#22D3EE]">
                      {job.part.cycleTimeMinutes !== null
                        ? `${job.part.cycleTimeMinutes} min`
                        : '—'}
                    </td>
                    <td className="px-3 py-3 text-white">
                      {job.operator?.fullName ?? '—'}
                    </td>
                    <td className="px-3 py-3 text-[#A1A1A1]">
                      {job.shift?.name ?? '—'}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-3 text-[#A1A1A1]">
                      {job.remarks ?? '—'}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRemarkTarget(job);
                            setRemarkDraft(job.remarks ?? '');
                          }}
                          title="Edit remark"
                          className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#22D3EE] hover:border-[#22D3EE]"
                        >
                          <MessageSquareText className="h-4 w-4" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(job)}
                            title="Delete job"
                            aria-label={`Delete ${job.jobNumber}`}
                            className="flex h-9 w-9 items-center justify-center border border-[#DC2626]/40 bg-[#DC2626]/10 text-[#F87171] hover:bg-[#DC2626]/20"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-[#333333] px-4 py-3 text-xs sm:flex-row">
          <div className="text-[#A1A1A1]">
            Showing <span className="font-semibold text-white">{startIdx}–{endIdx}</span>{' '}
            of <span className="font-semibold text-white">{total}</span> Jobs
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex min-h-[38px] items-center gap-1 border border-[#333333] bg-[#292929] px-3 text-[10px] uppercase tracking-[0.14em] text-white disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 tabular-nums text-[#A1A1A1]">
              Page {page} / {data?.totalPages ?? 1}
            </span>
            <button
              type="button"
              disabled={page >= (data?.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
              className="flex min-h-[38px] items-center gap-1 border border-[#333333] bg-[#292929] px-3 text-[10px] uppercase tracking-[0.14em] text-white disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </TerminalPanel>

      {/* Edit Remark Modal */}
      <Modal
        open={Boolean(remarkTarget)}
        title={`Edit Remarks — ${remarkTarget?.jobNumber ?? ''}`}
        subtitle="JOB AUDIT NOTE"
        onClose={() => setRemarkTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!remarkTarget) return;
            remarkMutation.mutate({
              id: remarkTarget.id,
              remarks: remarkDraft.trim() || null,
            });
          }}
          className="space-y-4"
        >
          <textarea
            rows={4}
            value={remarkDraft}
            onChange={(e) => setRemarkDraft(e.target.value)}
            placeholder="Enter operator or QA remarks..."
            className="w-full border border-[#333333] bg-[#292929] p-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRemarkTarget(null)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={remarkMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              Save Remark
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Job"
        message={`Delete job ${deleteTarget?.jobNumber ?? ''} (${deleteTarget?.part.name ?? ''})?`}
        confirmLabel="Delete Job"
        destructive
        isBusy={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
