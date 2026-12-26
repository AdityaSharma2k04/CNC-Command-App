import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { MachineStatus, MachineType } from '@cnc/shared';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type { FleetSummaryResponse, MachineWithRelations } from '../lib/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';

const STATUS_FILTERS: Array<'all' | MachineStatus> = [
  'all',
  'running',
  'idle',
  'setup',
  'maintenance',
  'offline',
];

const MACHINE_TYPES: MachineType[] = [
  'mill',
  'lathe',
  'router',
  'grinder',
  'edm',
  'laser',
  'press_brake',
  'other',
];

interface MachineFormState {
  machineCode: string;
  name: string;
  displayLabel: string;
  model: string;
  type: MachineType;
  status: MachineStatus;
  maxRpm: string;
  workArea: string;
  axes: string;
  controller: string;
  location: string;
}

const EMPTY_FORM: MachineFormState = {
  machineCode: '',
  name: '',
  displayLabel: '',
  model: '',
  type: 'mill',
  status: 'idle',
  maxRpm: '',
  workArea: '',
  axes: '',
  controller: '',
  location: '',
};

export function MachinesPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<'all' | MachineStatus>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMachine, setEditingMachine] =
    useState<MachineWithRelations | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<MachineWithRelations | null>(null);
  const [form, setForm] = useState<MachineFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const canManage = can('machine_management');
  const canFleetSummary = can('fleet_overview');

  const machinesQuery = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiClient.get<MachineWithRelations[]>('/api/machines'),
  });

  const fleetQuery = useQuery({
    queryKey: ['fleet-summary'],
    queryFn: () => apiClient.get<FleetSummaryResponse>('/api/machines/fleet-summary'),
    enabled: canFleetSummary,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['machines'] });
    void queryClient.invalidateQueries({ queryKey: ['fleet-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['alerts'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (payload: MachineFormState) => {
      const body = {
        machineCode: payload.machineCode.trim(),
        name: payload.name.trim(),
        displayLabel: payload.displayLabel.trim() || null,
        model: payload.model.trim() || null,
        type: payload.type,
        status: payload.status,
        maxRpm: payload.maxRpm ? Number(payload.maxRpm) : null,
        workArea: payload.workArea.trim() || null,
        axes: payload.axes ? Number(payload.axes) : null,
        controller: payload.controller.trim() || null,
        location: payload.location.trim() || null,
      };
      if (editingMachine) {
        return apiClient.patch(`/api/machines/${editingMachine.id}`, body);
      }
      return apiClient.post('/api/machines', body);
    },
    onSuccess: () => {
      notify(editingMachine ? 'Machine updated.' : 'Machine created.', 'success');
      setModalOpen(false);
      setEditingMachine(null);
      setForm(EMPTY_FORM);
      invalidateAll();
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to save machine.',
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: MachineStatus }) =>
      apiClient.patch(`/api/machines/${id}`, { status }),
    onSuccess: () => {
      notify('Machine status updated.', 'success');
      invalidateAll();
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Status update failed.',
        'error',
      );
    },
  });

  const ackFaultMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post(`/api/machines/${id}/fault/acknowledge`),
    onSuccess: () => {
      notify('Fault acknowledged.', 'info');
      invalidateAll();
    },
  });

  const clearFaultMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post(`/api/machines/${id}/fault`, { errorCode: null }),
    onSuccess: () => {
      notify('Fault cleared.', 'success');
      invalidateAll();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/machines/${id}`),
    onSuccess: () => {
      notify('Machine deleted.', 'info');
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err) => {
      notify(
        err instanceof ApiError ? err.message : 'Failed to delete machine.',
        'error',
      );
    },
  });

  const filteredMachines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (machinesQuery.data ?? []).filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.machineCode.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (m.model ?? '').toLowerCase().includes(q) ||
        (m.controller ?? '').toLowerCase().includes(q) ||
        (m.location ?? '').toLowerCase().includes(q)
      );
    });
  }, [machinesQuery.data, statusFilter, search]);

  const openCreateModal = () => {
    setEditingMachine(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (machine: MachineWithRelations) => {
    setEditingMachine(machine);
    setForm({
      machineCode: machine.machineCode,
      name: machine.name,
      displayLabel: machine.displayLabel ?? '',
      model: machine.model ?? '',
      type: machine.type,
      status: machine.status,
      maxRpm: machine.maxRpm !== null ? String(machine.maxRpm) : '',
      workArea: machine.workArea ?? '',
      axes: machine.axes !== null ? String(machine.axes) : '',
      controller: machine.controller ?? '',
      location: machine.location ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    saveMutation.mutate(form);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#A1A1A1]">
            OPERATIONS // WORKCENTER ASSETS
          </div>
          <h1 className="text-2xl font-bold tracking-wide text-white md:text-[28px]">
            Machine Management
          </h1>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.16em] text-white hover:bg-[#FF6600]/90"
          >
            <Plus className="h-4 w-4" />
            Add Machine
          </button>
        )}
      </div>

      {/* Fleet Summary KPI Strip (gated by fleet_overview) */}
      {canFleetSummary && fleetQuery.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {[
            { label: 'Total', value: fleetQuery.data.totalMachines, color: 'text-white' },
            { label: 'Running', value: fleetQuery.data.runningCount, color: 'text-[#34D399]' },
            { label: 'Setup', value: fleetQuery.data.setupCount, color: 'text-[#FF6600]' },
            { label: 'Idle', value: fleetQuery.data.idleCount, color: 'text-[#A1A1A1]' },
            { label: 'Faults', value: fleetQuery.data.activeFaultCount, color: 'text-[#F87171]' },
            { label: 'PM Due', value: fleetQuery.data.upcomingMaintenanceCount, color: 'text-[#FF6600]' },
          ].map((tile) => (
            <TerminalPanel key={tile.label} className="p-3">
              <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                {tile.label}
              </div>
              <div className={`mt-1 text-xl font-bold tabular-nums ${tile.color}`}>
                {tile.value}
              </div>
            </TerminalPanel>
          ))}
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] border px-3 text-[11px] uppercase tracking-[0.14em] transition-colors ${
                  active
                    ? 'border-[#FF6600]/40 bg-[#FF6600]/10 font-semibold text-[#FF6600]'
                    : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A1A1A1]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search machine, model, bay..."
            className="min-h-[40px] w-full border border-[#333333] bg-[#292929] pr-3 pl-9 text-xs text-white focus:border-[#FF6600] focus:outline-none"
          />
        </div>
      </div>

      {/* Machine Cards */}
      {machinesQuery.isLoading ? (
        <div className="py-12 text-center text-xs uppercase tracking-[0.18em] text-[#A1A1A1]">
          LOADING FLEET...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredMachines.map((machine) => (
            <TerminalPanel key={machine.id} brackets className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
                    {machine.displayLabel ?? machine.type}
                  </div>
                  <h2 className="text-xl font-bold text-white">
                    {machine.machineCode}{' '}
                    <span className="text-sm font-normal text-[#A1A1A1]">
                      — {machine.name}
                    </span>
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={machine.status} />
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(machine)}
                        aria-label={`Edit ${machine.machineCode}`}
                        className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#A1A1A1] hover:border-[#FF6600] hover:text-white"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(machine)}
                        aria-label={`Delete ${machine.machineCode}`}
                        className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#A1A1A1] hover:border-[#DC2626] hover:text-[#F87171]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Fault Alert Box */}
              {machine.errorCode && (
                <div className="border border-[#F87171]/50 bg-[#F87171]/10 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
                      <div>
                        <div className="text-xs font-bold uppercase tracking-[0.14em] text-[#F87171]">
                          FAULT {machine.errorCode}
                          {machine.faultAcknowledged && ' (ACKNOWLEDGED)'}
                        </div>
                        <div className="text-xs text-white">
                          {machine.errorMessage ?? 'Active machine alarm'}
                        </div>
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2">
                        {!machine.faultAcknowledged && (
                          <button
                            type="button"
                            onClick={() => ackFaultMutation.mutate(machine.id)}
                            className="flex min-h-[34px] items-center gap-1 border border-[#FF6600]/40 bg-[#1C1C1C] px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FF6600] hover:bg-[#FF6600]/20"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Acknowledge Fault
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => clearFaultMutation.mutate(machine.id)}
                          className="flex min-h-[34px] items-center gap-1 border border-[#34D399]/40 bg-[#1C1C1C] px-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#34D399] hover:bg-[#34D399]/20"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Clear Fault
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Specs Grid */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#333333] pt-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Model
                  </div>
                  <div className="text-white">{machine.model ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Controller
                  </div>
                  <div className="text-white">{machine.controller ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Location
                  </div>
                  <div className="text-white">{machine.location ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Max RPM
                  </div>
                  <div className="tabular-nums text-white">
                    {machine.maxRpm ? `${machine.maxRpm.toLocaleString()} RPM` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Work Area
                  </div>
                  <div className="text-white">{machine.workArea ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                    Axes
                  </div>
                  <div className="text-white">{machine.axes ?? '—'}</div>
                </div>
              </div>

              {/* Status Selector & Active Assignment */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#333333] pt-3 text-xs">
                <div className="space-y-1 text-[#A1A1A1]">
                  <div>
                    Operator:{' '}
                    <span className="text-white">
                      {machine.currentOperator?.fullName ?? 'Unassigned'}
                    </span>
                  </div>
                  <div>
                    Active Job:{' '}
                    {machine.currentJob ? (
                      <span className="text-[#FF6600]">
                        {machine.currentJob.jobNumber}
                        {machine.currentJob.part?.name
                          ? ` — ${machine.currentJob.part.name}`
                          : ''}
                      </span>
                    ) : (
                      <span className="text-[#A1A1A1]">None</span>
                    )}
                  </div>
                </div>
                {canManage && (
                  <label className="flex items-center gap-2">
                    <span className="text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                      Status
                    </span>
                    <select
                      value={machine.status}
                      onChange={(e) =>
                        statusMutation.mutate({
                          id: machine.id,
                          status: e.target.value as MachineStatus,
                        })
                      }
                      className="min-h-[36px] border border-[#333333] bg-[#292929] px-2.5 text-xs uppercase text-white focus:border-[#FF6600] focus:outline-none"
                    >
                      {STATUS_FILTERS.filter((s) => s !== 'all').map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </TerminalPanel>
          ))}
        </div>
      )}

      {/* Create / Edit Machine Modal */}
      <Modal
        open={modalOpen}
        title={editingMachine ? `Edit ${editingMachine.machineCode}` : 'Add Machine'}
        subtitle="WORKCENTER CONFIGURATION"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleFormSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Machine Code
              </label>
              <input
                type="text"
                value={form.machineCode}
                onChange={(e) => setForm({ ...form, machineCode: e.target.value })}
                required
                placeholder="CNC-04"
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Type
              </label>
              <select
                value={form.type}
                onChange={(e) =>
                  setForm({ ...form, type: e.target.value as MachineType })
                }
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs uppercase text-white focus:border-[#FF6600] focus:outline-none"
              >
                {MACHINE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Name
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              placeholder="5-Axis Machining Center"
              className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Display Label
              </label>
              <input
                type="text"
                value={form.displayLabel}
                onChange={(e) => setForm({ ...form, displayLabel: e.target.value })}
                placeholder="VMC CELL"
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Model
              </label>
              <input
                type="text"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Max RPM
              </label>
              <input
                type="number"
                min={0}
                value={form.maxRpm}
                onChange={(e) => setForm({ ...form, maxRpm: e.target.value })}
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Axes
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={form.axes}
                onChange={(e) => setForm({ ...form, axes: e.target.value })}
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as MachineStatus })
                }
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs uppercase text-white focus:border-[#FF6600] focus:outline-none"
              >
                {STATUS_FILTERS.filter((s) => s !== 'all').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Controller
              </label>
              <input
                type="text"
                value={form.controller}
                onChange={(e) => setForm({ ...form, controller: e.target.value })}
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Location
              </label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Work Area
            </label>
            <input
              type="text"
              value={form.workArea}
              onChange={(e) => setForm({ ...form, workArea: e.target.value })}
              placeholder="500x450x400mm"
              className="min-h-[40px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>

          {formError && (
            <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#A1A1A1] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-5 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'SAVING...' : editingMachine ? 'Save Changes' : 'Create Machine'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Machine"
        message={`Permanently delete ${deleteTarget?.machineCode ?? ''} (${deleteTarget?.name ?? ''})?`}
        confirmLabel="Delete Machine"
        destructive
        isBusy={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
