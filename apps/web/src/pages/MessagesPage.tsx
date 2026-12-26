import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  Plus,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { AlertPriority, NoteCategory } from '@cnc/shared';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type {
  AlertItemWithRelations,
  AlertsDetailResponse,
  PersonnelNoteWithEmployee,
  RosterEmployee,
} from '../lib/types';

type MessagesTab = 'alerts' | 'notes';

export function MessagesPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();
  const canNotes = can('personnel_note');
  const canRoster = can('operator_pin_access');

  const [activeTab, setActiveTab] = useState<MessagesTab>('alerts');
  const [priorityFilter, setPriorityFilter] = useState<AlertPriority | 'all'>('all');
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);

  // Notes state
  const [noteEmployeeFilter, setNoteEmployeeFilter] = useState('');
  const [noteCategoryFilter, setNoteCategoryFilter] = useState<NoteCategory | 'all'>('all');
  const [addNoteOpen, setAddNoteOpen] = useState(false);
  const [newNoteEmpId, setNewNoteEmpId] = useState('');
  const [newNoteCategory, setNewNoteCategory] = useState<NoteCategory>('general');
  const [newNoteText, setNewNoteText] = useState('');
  const [deleteNoteTarget, setDeleteNoteTarget] =
    useState<PersonnelNoteWithEmployee | null>(null);

  const alertsQuery = useQuery({
    queryKey: ['alerts', 'list', priorityFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      const qs = params.toString();
      return apiClient.get<AlertsDetailResponse>(
        `/api/messages/alerts${qs ? `?${qs}` : ''}`,
      );
    },
  });

  const rosterQuery = useQuery({
    queryKey: ['attendance', 'roster'],
    queryFn: () => apiClient.get<RosterEmployee[]>('/api/attendance/roster'),
    enabled: canRoster,
  });

  const notesQuery = useQuery({
    queryKey: ['messages', 'notes', noteEmployeeFilter, noteCategoryFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (noteEmployeeFilter) params.set('employeeId', noteEmployeeFilter);
      if (noteCategoryFilter !== 'all') params.set('category', noteCategoryFilter);
      const qs = params.toString();
      return apiClient.get<PersonnelNoteWithEmployee[]>(
        `/api/messages/notes${qs ? `?${qs}` : ''}`,
      );
    },
    enabled: canNotes,
  });

  const alerts = alertsQuery.data?.alerts ?? [];
  const selectedAlert: AlertItemWithRelations | null =
    alerts.find((a) => a.id === selectedAlertId) ?? alerts[0] ?? null;

  useEffect(() => {
    if (!selectedAlertId && alerts.length > 0) {
      setSelectedAlertId(alerts[0]?.id ?? null);
    }
  }, [alerts, selectedAlertId]);

  useEffect(() => {
    if (!newNoteEmpId && (rosterQuery.data?.length ?? 0) > 0) {
      setNewNoteEmpId(rosterQuery.data?.[0]?.id ?? '');
    }
  }, [newNoteEmpId, rosterQuery.data]);

  const invalidateAlerts = () => {
    void queryClient.invalidateQueries({ queryKey: ['alerts'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const acknowledgeMutation = useMutation({
    mutationFn: ({ id, acknowledged }: { id: string; acknowledged: boolean }) =>
      apiClient.patch(`/api/messages/alerts/${id}/acknowledge`, { acknowledged }),
    onSuccess: () => {
      pushToast('success', 'Alert acknowledgement updated.');
      invalidateAlerts();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Action failed.');
    },
  });

  const assignTechMutation = useMutation({
    mutationFn: ({ id, technicianId }: { id: string; technicianId: string | null }) =>
      apiClient.patch(`/api/messages/alerts/${id}/assign-technician`, {
        technicianId,
      }),
    onSuccess: () => {
      pushToast('success', 'Technician assignment updated.');
      invalidateAlerts();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Assignment failed.');
    },
  });

  const dismissMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.patch(`/api/messages/alerts/${id}/dismiss`),
    onSuccess: () => {
      pushToast('success', 'Alert dismissed.');
      setSelectedAlertId(null);
      invalidateAlerts();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Dismiss failed.');
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/api/messages/notes', {
        employeeId: newNoteEmpId,
        category: newNoteCategory,
        note: newNoteText.trim(),
      }),
    onSuccess: () => {
      pushToast('success', 'Personnel note recorded.');
      setAddNoteOpen(false);
      setNewNoteText('');
      void queryClient.invalidateQueries({ queryKey: ['messages', 'notes'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to add note.');
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ ok: boolean }>(`/api/messages/notes/${id}`),
    onSuccess: () => {
      pushToast('success', 'Personnel note deleted.');
      setDeleteNoteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['messages', 'notes'] });
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Delete failed.');
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Communications // Dispatch &amp; Logs
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
            Messages &amp; Alerts
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`flex min-h-[44px] items-center gap-2 border px-4 text-xs uppercase tracking-[0.14em] ${
              activeTab === 'alerts'
                ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1]'
            }`}
          >
            <Bell className="h-4 w-4" />
            System Alerts ({alerts.length})
          </button>
          {canNotes && (
            <button
              type="button"
              onClick={() => setActiveTab('notes')}
              className={`flex min-h-[44px] items-center gap-2 border px-4 text-xs uppercase tracking-[0.14em] ${
                activeTab === 'notes'
                  ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                  : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1]'
              }`}
            >
              <ClipboardList className="h-4 w-4" />
              Personnel Notes
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: SYSTEM ALERTS */}
      {activeTab === 'alerts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['all', 'critical', 'warning', 'info'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`min-h-[40px] border px-3 text-[10px] font-semibold uppercase tracking-[0.16em] ${
                  priorityFilter === p
                    ? 'border-[#FF6600] bg-[#FF6600]/15 text-[#FF6600]'
                    : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Alert List */}
            <TerminalPanel className="overflow-hidden lg:col-span-5">
              {alerts.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#A1A1A1]">
                  No active alerts match this priority filter.
                </div>
              ) : (
                <ul className="divide-y divide-[#333333]">
                  {alerts.map((alert) => {
                    const isSelected = selectedAlert?.id === alert.id;
                    return (
                      <li key={alert.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedAlertId(alert.id)}
                          className={`w-full p-4 text-left transition-colors ${
                            isSelected
                              ? 'border-l-2 border-[#FF6600] bg-[#FF6600]/10'
                              : 'hover:bg-[#292929]/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <StatusPill status={alert.priority} />
                            <span className="text-[10px] uppercase tracking-[0.14em] text-[#A1A1A1]">
                              {alert.acknowledged ? 'ACK' : 'OPEN'}
                            </span>
                          </div>
                          <div className="mt-2 text-xs font-bold text-white">
                            {alert.title}
                          </div>
                          <div className="mt-1 line-clamp-2 text-[11px] text-[#A1A1A1]">
                            {alert.body}
                          </div>
                          {alert.machine && (
                            <div className="mt-1.5 text-[10px] text-[#FF6600]">
                              {alert.machine.machineCode} — {alert.machine.name}
                            </div>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TerminalPanel>

            {/* Alert Detail Panel */}
            <TerminalPanel className="p-5 lg:col-span-7" brackets>
              {!selectedAlert ? (
                <div className="py-12 text-center text-xs text-[#A1A1A1]">
                  Select an alert from the list to inspect and triage.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#333333] pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <StatusPill status={selectedAlert.priority} />
                        {selectedAlert.machine && (
                          <span className="border border-[#FF6600]/30 bg-[#FF6600]/10 px-2 py-0.5 text-[10px] uppercase text-[#FF6600]">
                            {selectedAlert.machine.machineCode}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-2 text-lg font-bold text-white">
                        {selectedAlert.title}
                      </h2>
                    </div>
                    <span className="text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                      {selectedAlert.acknowledged ? 'ACKNOWLEDGED' : 'UNACKNOWLEDGED'}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-[#A1A1A1]">
                    {selectedAlert.body}
                  </p>

                  {canRoster && (
                    <div className="border border-[#333333] bg-[#292929]/40 p-4">
                      <label className="mb-2 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                        <UserCheck className="h-3.5 w-3.5 text-[#22D3EE]" />
                        Assign Technician
                      </label>
                      <select
                        aria-label="Assign technician"
                        value={selectedAlert.assignedTechnicianId ?? ''}
                        onChange={(e) =>
                          assignTechMutation.mutate({
                            id: selectedAlert.id,
                            technicianId: e.target.value || null,
                          })
                        }
                        className="min-h-[44px] w-full border border-[#333333] bg-[#1C1C1C] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                      >
                        <option value="">-- Unassigned --</option>
                        {(rosterQuery.data ?? []).map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.employeeCode} — {emp.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      disabled={acknowledgeMutation.isPending}
                      onClick={() =>
                        acknowledgeMutation.mutate({
                          id: selectedAlert.id,
                          acknowledged: !selectedAlert.acknowledged,
                        })
                      }
                      className="flex min-h-[44px] items-center gap-2 bg-[#34D399] px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#151515] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {selectedAlert.acknowledged ? 'Unacknowledge' : 'Acknowledge'}
                    </button>
                    <button
                      type="button"
                      disabled={dismissMutation.isPending}
                      onClick={() => dismissMutation.mutate(selectedAlert.id)}
                      className="flex min-h-[44px] items-center gap-2 border border-[#DC2626]/40 bg-[#DC2626]/15 px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#F87171] hover:bg-[#DC2626]/25 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      Dismiss
                    </button>
                  </div>
                </div>
              )}
            </TerminalPanel>
          </div>
        </div>
      )}

      {/* TAB 2: PERSONNEL NOTES */}
      {activeTab === 'notes' && canNotes && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {canRoster && (
                <select
                  aria-label="Filter notes by employee"
                  value={noteEmployeeFilter}
                  onChange={(e) => setNoteEmployeeFilter(e.target.value)}
                  className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white"
                >
                  <option value="">All Employees</option>
                  {(rosterQuery.data ?? []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employeeCode} — {emp.fullName}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filter notes by category"
                value={noteCategoryFilter}
                onChange={(e) =>
                  setNoteCategoryFilter(e.target.value as NoteCategory | 'all')
                }
                className="min-h-[44px] border border-[#333333] bg-[#292929] px-3 text-xs text-white"
              >
                <option value="all">All Categories</option>
                <option value="general">General</option>
                <option value="certification">Certification</option>
                <option value="incident">Incident</option>
                <option value="performance_review">Performance Review</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setAddNoteOpen(true)}
              className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white"
            >
              <Plus className="h-4 w-4" />
              Add Note
            </button>
          </div>

          {(notesQuery.data?.length ?? 0) === 0 ? (
            <TerminalPanel className="p-8 text-center text-xs text-[#A1A1A1]">
              No personnel notes found.
            </TerminalPanel>
          ) : (
            <div className="space-y-3">
              {notesQuery.data?.map((n) => (
                <TerminalPanel key={n.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-white">
                        {n.employee.fullName}
                      </span>
                      <span className="text-[10px] text-[#A1A1A1]">
                        {n.employee.employeeCode}
                      </span>
                      <StatusPill status="info" label={n.category.replace('_', ' ')} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteNoteTarget(n)}
                      aria-label="Delete personnel note"
                      className="flex h-8 w-8 items-center justify-center border border-[#DC2626]/40 bg-[#DC2626]/10 text-[#F87171]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-white">{n.note}</p>
                  <div className="mt-2 text-[10px] text-[#A1A1A1]">
                    Logged by {n.authorName}
                  </div>
                </TerminalPanel>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add Personnel Note Modal */}
      <Modal
        open={addNoteOpen}
        title="Add Personnel Note"
        subtitle="HR & COMPLIANCE LOG"
        onClose={() => setAddNoteOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newNoteEmpId || !newNoteText.trim()) return;
            addNoteMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Employee *
            </label>
            <select
              required
              value={newNoteEmpId}
              onChange={(e) => setNewNoteEmpId(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              {(rosterQuery.data ?? []).map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employeeCode} — {emp.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Category
            </label>
            <select
              value={newNoteCategory}
              onChange={(e) => setNewNoteCategory(e.target.value as NoteCategory)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              <option value="general">General</option>
              <option value="certification">Certification</option>
              <option value="incident">Incident</option>
              <option value="performance_review">Performance Review</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Note *
            </label>
            <textarea
              required
              rows={4}
              value={newNoteText}
              onChange={(e) => setNewNoteText(e.target.value)}
              className="w-full border border-[#333333] bg-[#292929] p-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddNoteOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={addNoteMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              Save Note
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteNoteTarget)}
        title="Delete Personnel Note"
        message={`Delete note for ${deleteNoteTarget?.employee.fullName ?? ''}?`}
        confirmLabel="Delete"
        destructive
        isBusy={deleteNoteMutation.isPending}
        onConfirm={() => {
          if (deleteNoteTarget) deleteNoteMutation.mutate(deleteNoteTarget.id);
        }}
        onCancel={() => setDeleteNoteTarget(null)}
      />
    </div>
  );
}
