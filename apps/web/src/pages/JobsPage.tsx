import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Edit3,
  FileCode2,
  Maximize2,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { JobStatus } from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type { JobWithRelations } from '../lib/types';
import { AuthImage } from '../components/AuthImage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { JobWizardModal } from '../components/JobWizardModal';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';

type QueueFilter = 'all' | 'active' | 'pending' | 'on_hold' | 'completed';

const QUEUE_TABS: Array<{ key: QueueFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'pending', label: 'Pending' },
  { key: 'on_hold', label: 'On Hold' },
  { key: 'completed', label: 'Completed' },
];

function matchesQueueFilter(status: JobStatus, filter: QueueFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return status === 'in_progress';
  return status === filter;
}

export function JobsPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const drawingInputRef = useRef<HTMLInputElement | null>(null);

  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardEditingJob, setWizardEditingJob] =
    useState<JobWithRelations | null>(null);

  const [conflictDialog, setConflictDialog] = useState<{
    jobId: string;
    message: string;
    action: 'start' | 'resume';
  } | null>(null);
  const [completeTarget, setCompleteTarget] =
    useState<JobWithRelations | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<JobWithRelations | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);

  const canCreate = can('new_job_creation');
  const canSchedule = can('job_scheduler');
  const canViewDrawing = can('technical_drawing_viewer');
  const canUploadDrawing = can('new_job_creation') || can('job_scheduler');

  const jobsQuery = useQuery({
    queryKey: ['jobs'],
    queryFn: () => apiClient.get<JobWithRelations[]>('/api/jobs'),
  });

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (jobsQuery.data ?? [])
      .filter((job) => !job.isSystem)
      .filter((job) => matchesQueueFilter(job.status, queueFilter))
      .filter((job) => {
        if (!q) return true;
        return (
          job.jobNumber.toLowerCase().includes(q) ||
          job.part.name.toLowerCase().includes(q) ||
          job.partNumberSnapshot.toLowerCase().includes(q) ||
          (job.customer ?? '').toLowerCase().includes(q)
        );
      });
  }, [jobsQuery.data, queueFilter, search]);

  useEffect(() => {
    if (!selectedJobId && filteredJobs.length > 0) {
      setSelectedJobId(filteredJobs[0].id);
    }
  }, [filteredJobs, selectedJobId]);

  const selectedJobDetailQuery = useQuery({
    queryKey: ['jobs', 'detail', selectedJobId],
    queryFn: () => apiClient.get<JobWithRelations>(`/api/jobs/${selectedJobId}`),
    enabled: selectedJobId !== null,
  });

  const selectedJob =
    selectedJobDetailQuery.data ??
    (jobsQuery.data ?? []).find((j) => j.id === selectedJobId) ??
    null;

  const drawingQuery = useQuery({
    queryKey: ['parts', 'drawing', selectedJob?.partId],
    queryFn: () =>
      apiClient.get<{
        partId: string;
        drawingPath: string | null;
        resolvedUrl: string | null;
      }>(`/api/parts/${selectedJob!.partId}/drawing`),
    enabled: selectedJob !== null && canViewDrawing,
  });

  const invalidateJobQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    void queryClient.invalidateQueries({ queryKey: ['machines'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['timeline'] });
  };

  const startMutation = useMutation({
    mutationFn: ({
      jobId,
      forcePauseExisting,
    }: {
      jobId: string;
      forcePauseExisting?: boolean;
    }) =>
      apiClient.post<JobWithRelations>(`/api/jobs/${jobId}/start`, {
        forcePauseExisting: forcePauseExisting ?? false,
      }),
    onSuccess: (updated) => {
      setConflictDialog(null);
      notify(`Started ${updated.jobNumber}.`, 'success');
      invalidateJobQueries();
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.status === 409) {
        setConflictDialog({
          jobId: vars.jobId,
          message: err.message,
          action: 'start',
        });
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        notify(
          err.message || 'You can only control jobs on your assigned machine.',
          'error',
        );
        return;
      }
      notify(err instanceof ApiError ? err.message : 'Failed to start job.', 'error');
    },
  });

  const pauseMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiClient.post<JobWithRelations>(`/api/jobs/${jobId}/pause`),
    onSuccess: (updated) => {
      notify(`Paused ${updated.jobNumber}.`, 'info');
      invalidateJobQueries();
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to pause job.',
        'error',
      );
    },
  });

  const resumeMutation = useMutation({
    mutationFn: ({
      jobId,
      forcePauseExisting,
    }: {
      jobId: string;
      forcePauseExisting?: boolean;
    }) =>
      apiClient.post<JobWithRelations>(`/api/jobs/${jobId}/resume`, {
        forcePauseExisting: forcePauseExisting ?? false,
      }),
    onSuccess: (updated) => {
      setConflictDialog(null);
      notify(`Resumed ${updated.jobNumber}.`, 'success');
      invalidateJobQueries();
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.status === 409) {
        setConflictDialog({
          jobId: vars.jobId,
          message: err.message,
          action: 'resume',
        });
        return;
      }
      notify(
        err instanceof ApiError ? err.message : 'Failed to resume job.',
        'error',
      );
    },
  });

  const completeMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiClient.post<JobWithRelations>(`/api/jobs/${jobId}/complete`),
    onSuccess: (updated) => {
      setCompleteTarget(null);
      notify(`Completed ${updated.jobNumber}.`, 'success');
      invalidateJobQueries();
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to complete job.',
        'error',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (jobId: string) => apiClient.delete(`/api/jobs/${jobId}`),
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedJobId(null);
      notify('Job deleted.', 'info');
      invalidateJobQueries();
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to delete job.',
        'error',
      );
    },
  });

  const uploadDrawingMutation = useMutation({
    mutationFn: async ({ partId, file }: { partId: string; file: File }) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiClient.post(`/api/parts/${partId}/drawing`, formData);
    },
    onSuccess: () => {
      notify('Technical drawing uploaded.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['parts', 'drawing'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Drawing upload failed.',
        'error',
      );
    },
  });

  const resolvedDrawingUrl =
    drawingQuery.data?.resolvedUrl ?? selectedJob?.part.resolvedDrawingUrl ?? null;

  const progressPct =
    selectedJob && selectedJob.quantity > 0
      ? Math.min(
          100,
          Math.round((selectedJob.completedQuantity / selectedJob.quantity) * 100),
        )
      : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
            OPERATIONS // PRODUCTION QUEUE
          </div>
          <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
            Job Management
          </h1>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setWizardEditingJob(null);
              setWizardOpen(true);
            }}
            className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.16em] text-white hover:bg-[#FF6600]/90"
          >
            <Plus className="h-4 w-4" />
            New Job
          </button>
        )}
      </div>

      {/* Master-Detail Layout (stacks cleanly on < 768px) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Production Queue */}
        <TerminalPanel className="flex flex-col lg:col-span-5 xl:col-span-4">
          <div className="space-y-3 border-b border-[#333333] p-3">
            <div className="flex flex-wrap gap-1">
              {QUEUE_TABS.map((tab) => {
                const active = queueFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setQueueFilter(tab.key)}
                    className={`min-h-[34px] border px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${
                      active
                        ? 'border-[#FF6600]/40 bg-[#FF6600]/10 text-[#FF6600]'
                        : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A1A1A1]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search part, job, customer..."
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] pr-3 pl-9 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[480px] divide-y divide-[#333333] overflow-y-auto lg:max-h-[calc(100vh-260px)]">
            {jobsQuery.isLoading ? (
              <div className="p-6 text-center text-xs uppercase tracking-[0.16em] text-[#A1A1A1]">
                LOADING QUEUE...
              </div>
            ) : filteredJobs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A1A1A1]">
                No jobs match this filter.
              </div>
            ) : (
              filteredJobs.map((job) => {
                const isSelected = job.id === selectedJobId;
                const pct =
                  job.quantity > 0
                    ? Math.min(100, Math.round((job.completedQuantity / job.quantity) * 100))
                    : 0;
                return (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => setSelectedJobId(job.id)}
                    className={`w-full p-3.5 text-left transition-colors ${
                      isSelected
                        ? 'border-l-2 border-l-[#FF6600] bg-[#FF6600]/10'
                        : 'hover:bg-[#292929]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#FF6600]">
                          {job.jobNumber}
                        </div>
                        <div className="text-sm font-semibold text-white">
                          {job.part.name}
                        </div>
                        <div className="text-[11px] text-[#A1A1A1]">
                          {job.partNumberSnapshot}
                          {job.machine ? ` · ${job.machine.machineCode}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusPill status={job.status} />
                        <StatusPill
                          status={
                            job.priority === 'urgent'
                              ? 'critical'
                              : job.priority === 'high'
                                ? 'warning'
                                : 'idle'
                          }
                          label={job.priority}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 bg-[#292929]">
                        <div
                          className="h-full bg-[#34D399]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[10px] tabular-nums text-[#A1A1A1]">
                        {job.completedQuantity}/{job.quantity}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </TerminalPanel>

        {/* Right Job Focus Panel */}
        <div className="lg:col-span-7 xl:col-span-8">
          {!selectedJob ? (
            <TerminalPanel brackets className="p-10 text-center">
              <div className="text-xs uppercase tracking-[0.18em] text-[#A1A1A1]">
                Select a job from the production queue to inspect details.
              </div>
            </TerminalPanel>
          ) : (
            <TerminalPanel brackets className="space-y-6 p-5">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#333333] pb-4">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#FF6600]">
                    {selectedJob.jobNumber} // {selectedJob.partNumberSnapshot}
                  </div>
                  <h2 className="mt-1 text-2xl font-bold text-white">
                    {selectedJob.part.name}
                  </h2>
                  <div className="mt-1 text-xs text-[#A1A1A1]">
                    Customer: {selectedJob.customer ?? '—'} · Machine:{' '}
                    <span className="text-white">
                      {selectedJob.machine?.machineCode ?? 'Unassigned'}
                    </span>{' '}
                    · Operator:{' '}
                    <span className="text-white">
                      {selectedJob.operator?.fullName ?? 'Unassigned'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusPill status={selectedJob.status} />
                  <StatusPill
                    status={
                      selectedJob.priority === 'urgent'
                        ? 'critical'
                        : selectedJob.priority === 'high'
                          ? 'warning'
                          : 'idle'
                    }
                    label={`${selectedJob.priority} PRIORITY`}
                  />
                </div>
              </div>

              {/* Action Controls: START OPERATION strictly ABOVE/BEFORE PAUSE/RESUME */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
                <button
                  type="button"
                  disabled={
                    selectedJob.status === 'in_progress' ||
                    selectedJob.status === 'completed' ||
                    startMutation.isPending
                  }
                  onClick={() =>
                    startMutation.mutate({ jobId: selectedJob.id })
                  }
                  className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-5 text-xs font-bold uppercase tracking-[0.16em] text-white hover:bg-[#FF6600]/90 disabled:opacity-40"
                >
                  <Play className="h-4 w-4" />
                  START OPERATION
                </button>

                {selectedJob.status === 'on_hold' ? (
                  <button
                    type="button"
                    disabled={resumeMutation.isPending}
                    onClick={() =>
                      resumeMutation.mutate({ jobId: selectedJob.id })
                    }
                    className="flex min-h-[44px] items-center justify-center gap-2 border border-[#34D399]/50 bg-[#34D399]/10 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-[#34D399] hover:bg-[#34D399]/20 disabled:opacity-40"
                  >
                    <Play className="h-4 w-4" />
                    RESUME OPERATION
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      selectedJob.status !== 'in_progress' ||
                      pauseMutation.isPending
                    }
                    onClick={() => pauseMutation.mutate(selectedJob.id)}
                    className="flex min-h-[44px] items-center justify-center gap-2 border border-[#333333] bg-[#292929] px-4 text-xs font-semibold uppercase tracking-[0.14em] text-white hover:border-[#FF6600] disabled:opacity-40"
                  >
                    <Pause className="h-4 w-4" />
                    PAUSE OPERATION
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    selectedJob.status === 'completed' ||
                    completeMutation.isPending
                  }
                  onClick={() => setCompleteTarget(selectedJob)}
                  className="flex min-h-[44px] items-center justify-center gap-2 border border-[#22D3EE]/50 bg-[#22D3EE]/10 px-4 text-xs font-semibold uppercase tracking-[0.14em] text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  COMPLETE JOB
                </button>

                {canSchedule && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setWizardEditingJob(selectedJob);
                        setWizardOpen(true);
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-2 border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white hover:border-[#FF6600]"
                    >
                      <Edit3 className="h-4 w-4" />
                      EDIT JOB
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selectedJob)}
                      className="flex min-h-[44px] items-center justify-center gap-2 border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 text-xs uppercase tracking-[0.14em] text-[#F87171] hover:bg-[#DC2626]/20"
                    >
                      <Trash2 className="h-4 w-4" />
                      DELETE JOB
                    </button>
                  </>
                )}
              </div>

              {/* Estimates & Linked Program */}
              <div className="space-y-3 border border-[#333333] bg-[#151515] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Quantity Progress
                  </span>
                  <span className="tabular-nums text-white">
                    {selectedJob.completedQuantity} / {selectedJob.quantity} ({progressPct}%) ·{' '}
                    <span className="text-[#F87171]">
                      {selectedJob.scrapQuantity} scrap
                    </span>{' '}
                    · Today: {selectedJob.dailyCompleted}/{selectedJob.dailyTarget}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#292929]">
                  <div
                    className="h-full bg-[#FF6600] transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                {selectedJob.gcodeFile && (
                  <div className="pt-1">
                    <Link
                      to={`/g-codes?file=${encodeURIComponent(selectedJob.gcodeFile.id)}`}
                      className="inline-flex items-center gap-2 border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-3 py-1.5 text-xs text-[#22D3EE] hover:bg-[#22D3EE]/20"
                    >
                      <FileCode2 className="h-4 w-4" />
                      {selectedJob.gcodeFile.fileName} ({selectedJob.gcodeFile.sizeKb.toFixed(2)} KB)
                    </Link>
                  </div>
                )}
              </div>

              {/* Required Tooling Loadout (embedded from GET /api/jobs/:id — NO inventory permission needed!) */}
              <div>
                <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Required Tooling Loadout ({selectedJob.tooling.length})
                </h3>
                {selectedJob.tooling.length === 0 ? (
                  <div className="border border-dashed border-[#333333] bg-[#151515] p-3 text-xs text-[#A1A1A1]">
                    No tooling linked to this job.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {selectedJob.tooling.map((tool) => (
                      <div
                        key={tool.toolId}
                        className="flex items-center justify-between border border-[#333333] bg-[#292929] px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            title={tool.available ? 'Available' : `Unavailable (${tool.status})`}
                            className={`h-2.5 w-2.5 rounded-full ${
                              tool.available ? 'bg-[#34D399]' : 'bg-[#F87171]'
                            }`}
                          />
                          <div>
                            <div className="text-xs font-bold text-white">
                              {tool.toolCode} — {tool.name}
                            </div>
                            {tool.detail && (
                              <div className="text-[10px] text-[#A1A1A1]">
                                {tool.detail}
                              </div>
                            )}
                          </div>
                        </div>
                        <StatusPill
                          status={tool.available ? 'running' : 'fault'}
                          label={tool.status}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Part Specs & Technical Drawing Viewer */}
              {canViewDrawing && (
                <div className="grid grid-cols-1 gap-4 border-t border-[#333333] pt-4 md:grid-cols-2">
                  <div className="space-y-2 text-xs">
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#A1A1A1]">
                      Part Specifications
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Material</div>
                        <div className="mt-0.5 text-white">{selectedJob.part.material ?? '—'}</div>
                      </div>
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Tolerance</div>
                        <div className="mt-0.5 text-white">{selectedJob.part.tolerance ?? '—'}</div>
                      </div>
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Surface Finish</div>
                        <div className="mt-0.5 text-white">{selectedJob.part.surfaceFinish ?? '—'}</div>
                      </div>
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Drawing / Rev</div>
                        <div className="mt-0.5 text-white">
                          {selectedJob.part.drawingNumber ?? '—'}{' '}
                          {selectedJob.part.revision ? `(${selectedJob.part.revision})` : ''}
                        </div>
                      </div>
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Setup Time</div>
                        <div className="mt-0.5 tabular-nums text-white">
                          {selectedJob.part.setupTimeMinutes !== null
                            ? `${selectedJob.part.setupTimeMinutes} min`
                            : '—'}
                        </div>
                      </div>
                      <div className="border border-[#333333] bg-[#151515] p-2.5">
                        <div className="text-[10px] uppercase text-[#A1A1A1]">Cycle Time</div>
                        <div className="mt-0.5 tabular-nums text-white">
                          {selectedJob.part.cycleTimeMinutes !== null
                            ? `${selectedJob.part.cycleTimeMinutes} min`
                            : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#A1A1A1]">
                        Technical Drawing
                      </h3>
                      <div className="flex items-center gap-2">
                        {resolvedDrawingUrl && (
                          <button
                            type="button"
                            onClick={() => setZoomOpen(true)}
                            className="flex items-center gap-1 border border-[#333333] bg-[#292929] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-white hover:border-[#FF6600]"
                          >
                            <Maximize2 className="h-3 w-3" />
                            Zoom
                          </button>
                        )}
                        {canUploadDrawing && (
                          <>
                            <input
                              ref={drawingInputRef}
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file && selectedJob) {
                                  uploadDrawingMutation.mutate({
                                    partId: selectedJob.partId,
                                    file,
                                  });
                                }
                              }}
                            />
                            <button
                              type="button"
                              disabled={uploadDrawingMutation.isPending}
                              onClick={() => drawingInputRef.current?.click()}
                              className="flex items-center gap-1 border border-[#FF6600]/40 bg-[#FF6600]/10 px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[#FF6600] hover:bg-[#FF6600]/20"
                            >
                              <Upload className="h-3 w-3" />
                              Upload
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <AuthImage
                      src={resolvedDrawingUrl}
                      alt={`${selectedJob.part.name} technical drawing`}
                      className="h-48 w-full object-contain bg-[#151515]"
                      onRefreshUrl={() => drawingQuery.refetch()}
                    />
                  </div>
                </div>
              )}
            </TerminalPanel>
          )}
        </div>
      </div>

      {/* 6-Section Job Wizard Overlay */}
      <JobWizardModal
        open={wizardOpen}
        editingJob={wizardEditingJob}
        onClose={() => {
          setWizardOpen(false);
          setWizardEditingJob(null);
        }}
        onSaved={(saved) => {
          setWizardOpen(false);
          setWizardEditingJob(null);
          setSelectedJobId(saved.id);
        }}
      />

      {/* Conflict Dialog on 409 Start/Resume */}
      <ConfirmDialog
        open={conflictDialog !== null}
        title="Active Job Conflict"
        message={`${conflictDialog?.message ?? 'Another job is already active on this machine.'} Pause the existing job and proceed?`}
        confirmLabel="Pause Existing & Start"
        isBusy={startMutation.isPending || resumeMutation.isPending}
        onCancel={() => setConflictDialog(null)}
        onConfirm={() => {
          if (!conflictDialog) return;
          if (conflictDialog.action === 'start') {
            startMutation.mutate({
              jobId: conflictDialog.jobId,
              forcePauseExisting: true,
            });
          } else {
            resumeMutation.mutate({
              jobId: conflictDialog.jobId,
              forcePauseExisting: true,
            });
          }
        }}
      />

      <ConfirmDialog
        open={completeTarget !== null}
        title="Complete Job"
        message={`Mark ${completeTarget?.jobNumber ?? ''} as completed and release its machine?`}
        confirmLabel="Complete Job"
        isBusy={completeMutation.isPending}
        onCancel={() => setCompleteTarget(null)}
        onConfirm={() => {
          if (completeTarget) completeMutation.mutate(completeTarget.id);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Job"
        message={`Permanently delete ${deleteTarget?.jobNumber ?? ''} (${deleteTarget?.part.name ?? ''})?`}
        confirmLabel="Delete Job"
        destructive
        isBusy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />

      <Modal
        open={zoomOpen}
        title={`${selectedJob?.part.name ?? 'Part'} — Drawing`}
        subtitle={selectedJob?.part.drawingNumber ?? 'TECHNICAL DRAWING'}
        onClose={() => setZoomOpen(false)}
        maxWidthClass="max-w-5xl"
      >
        <AuthImage
          src={resolvedDrawingUrl}
          alt="Fullscreen technical drawing"
          className="max-h-[75vh] w-full object-contain bg-[#151515]"
          onRefreshUrl={() => drawingQuery.refetch()}
        />
      </Modal>
    </div>
  );
}
