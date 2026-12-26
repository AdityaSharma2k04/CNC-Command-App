import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Lock,
  Save,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AccessPermissionDto,
  FactorySettingsDto,
  UserRole,
  UserStatus,
} from '@cnc/shared';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import { downloadTextFile } from '../lib/csv';
import type {
  EmployeeDto,
  SettingsUserDto,
  ShiftDto,
} from '../lib/types';

export function SettingsPage() {
  const { can, refreshMe } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();
  const canManageRoles = can('employee_shift_role_permissions');

  // Factory settings form
  const [factoryName, setFactoryName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  // Create user modal
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('operator');
  const [newEmployeeId, setNewEmployeeId] = useState('');

  const permissionsQuery = useQuery({
    queryKey: ['settings', 'permissions'],
    queryFn: () =>
      apiClient.get<AccessPermissionDto[]>('/api/settings/permissions'),
  });

  const factoryQuery = useQuery({
    queryKey: ['settings', 'factory'],
    queryFn: () => apiClient.get<FactorySettingsDto>('/api/settings/factory'),
  });

  const usersQuery = useQuery({
    queryKey: ['settings', 'users'],
    queryFn: () => apiClient.get<SettingsUserDto[]>('/api/settings/users'),
    enabled: canManageRoles,
  });

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts'],
    queryFn: () => apiClient.get<ShiftDto[]>('/api/attendance/shifts'),
    enabled: canManageRoles,
  });

  const employeesQuery = useQuery({
    queryKey: ['attendance', 'employees'],
    queryFn: () => apiClient.get<EmployeeDto[]>('/api/attendance/employees'),
    enabled: canManageRoles && can('employee_access_directory'),
  });

  useEffect(() => {
    if (factoryQuery.data) {
      setFactoryName(factoryQuery.data.factoryName);
      setTimezone(factoryQuery.data.timezone);
    }
  }, [factoryQuery.data]);

  const togglePermMutation = useMutation({
    mutationFn: (row: { featureKey: string; lead: boolean; operator: boolean }) =>
      apiClient.put<AccessPermissionDto[]>('/api/settings/permissions', {
        permissions: [row],
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings', 'permissions'], updated);
      void queryClient.invalidateQueries({ queryKey: ['settings', 'permissions'] });
      void refreshMe().catch(() => {});
      pushToast('success', 'Permission matrix updated.');
    },
    onError: (err) => {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Failed to update permission.',
      );
    },
  });

  const saveFactoryMutation = useMutation({
    mutationFn: () =>
      apiClient.put<FactorySettingsDto>('/api/settings/factory', {
        factoryName: factoryName.trim(),
        timezone: timezone.trim(),
      }),
    onSuccess: () => {
      pushToast('success', 'Factory configuration saved.');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'factory'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Failed to save factory settings.',
      );
    },
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiClient.post<SettingsUserDto>('/api/settings/users', {
        email: newEmail.trim().toLowerCase(),
        displayName: newDisplayName.trim(),
        password: newPassword,
        role: newRole,
        status: 'active',
        employeeId: newEmployeeId || null,
      }),
    onSuccess: () => {
      pushToast('success', 'User account created (verified).');
      setCreateUserOpen(false);
      setNewEmail('');
      setNewDisplayName('');
      setNewPassword('');
      setNewRole('operator');
      setNewEmployeeId('');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'users'] });
    },
    onError: (err) => {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Failed to create user.',
      );
    },
  });

  const updateUserRoleMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      role?: UserRole;
      status?: UserStatus;
      shiftId?: string | null;
    }) =>
      apiClient.patch(`/api/settings/users/${payload.id}/role`, {
        ...(payload.role !== undefined ? { role: payload.role } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.shiftId !== undefined ? { shiftId: payload.shiftId } : {}),
      }),
    onSuccess: () => {
      pushToast('success', 'User role/shift updated.');
      void queryClient.invalidateQueries({ queryKey: ['settings', 'users'] });
      void refreshMe().catch(() => {});
    },
    onError: (err) => {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Role update failed.',
      );
    },
  });

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      const backup = await apiClient.get<Record<string, unknown>>(
        '/api/settings/backup',
      );
      downloadTextFile(
        `cnc-command-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup, null, 2),
        'application/json',
      );
      pushToast('success', 'JSON backup downloaded.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.message : 'Backup export failed.',
      );
    } finally {
      setDownloadingBackup(false);
    }
  };

  const permissions = permissionsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
          Administration // System Control
        </div>
        <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
          System Configuration
        </h1>
      </div>

      {/* Factory Configuration & Backup */}
      <TerminalPanel className="p-5" brackets>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#22D3EE]">
              Environment
            </div>
            <h2 className="text-base font-bold uppercase tracking-wider text-white">
              Factory Configuration &amp; Backup
            </h2>
          </div>
          <button
            type="button"
            disabled={downloadingBackup}
            onClick={() => void handleDownloadBackup()}
            className="flex min-h-[44px] items-center justify-center gap-2 border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloadingBackup ? 'Exporting...' : 'Download JSON Backup'}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveFactoryMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-12 sm:items-end"
        >
          <div className="sm:col-span-5">
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Factory Name
            </label>
            <input
              required
              value={factoryName}
              onChange={(e) => setFactoryName(e.target.value)}
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Factory Timezone (IANA)
            </label>
            <input
              required
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Asia/Kolkata"
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={saveFactoryMutation.isPending}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Save
            </button>
          </div>
        </form>
      </TerminalPanel>

      {/* User Provisioning & Role/Shift Editor */}
      {canManageRoles && (
        <TerminalPanel className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[#333333] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#FF6600]" />
              <h2 className="text-base font-bold uppercase tracking-wider text-white">
                User Provisioning &amp; Role/Shift Editor
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCreateUserOpen(true)}
              className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white"
            >
              <UserPlus className="h-4 w-4" />
              Create User
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] bg-[#292929]/60 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Linked Employee</th>
                  <th className="px-4 py-3">Assigned Shift</th>
                </tr>
              </thead>
              <tbody>
                {(usersQuery.data ?? []).map((u) => (
                  <tr key={u.id} className="border-b border-[#333333]/60">
                    <td className="px-4 py-3">
                      <div className="font-bold text-white">{u.displayName}</div>
                      <div className="text-[10px] text-[#A1A1A1]">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={u.status} />
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Role for ${u.email}`}
                        value={u.role}
                        onChange={(e) =>
                          updateUserRoleMutation.mutate({
                            id: u.id,
                            role: e.target.value as UserRole,
                          })
                        }
                        className="min-h-[38px] border border-[#333333] bg-[#292929] px-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                      >
                        <option value="admin">admin</option>
                        <option value="lead">lead</option>
                        <option value="operator">operator</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-[#A1A1A1]">
                      {u.employee
                        ? `${u.employee.employeeCode} — ${u.employee.fullName}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {u.employee ? (
                        <select
                          aria-label={`Shift for ${u.email}`}
                          value={u.employee.shiftId ?? ''}
                          onChange={(e) =>
                            updateUserRoleMutation.mutate({
                              id: u.id,
                              shiftId: e.target.value || null,
                            })
                          }
                          className="min-h-[38px] border border-[#333333] bg-[#292929] px-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                        >
                          <option value="">Unassigned</option>
                          {(shiftsQuery.data ?? []).map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] text-[#A1A1A1]">
                          Link employee to assign shift
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TerminalPanel>
      )}

      {/* 32-Row RBAC Permission Matrix */}
      <TerminalPanel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#333333] px-5 py-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#FF6600]" />
            <div>
              <h2 className="text-base font-bold uppercase tracking-wider text-white">
                RBAC Permission Matrix ({permissions.length} Rows)
              </h2>
              <p className="text-[11px] text-[#A1A1A1]">
                Admin permissions are permanently locked. Lead and Operator toggles persist live.
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#333333] bg-[#292929]/60 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                <th className="w-12 px-4 py-3">#</th>
                <th className="px-4 py-3">Feature</th>
                <th className="px-4 py-3">Key</th>
                <th className="px-4 py-3 text-center">Admin</th>
                <th className="px-4 py-3 text-center">Lead</th>
                <th className="px-4 py-3 text-center">Operator</th>
              </tr>
            </thead>
            <tbody>
              {permissions.map((perm, idx) => (
                <tr
                  key={perm.featureKey}
                  className="border-b border-[#333333]/60 hover:bg-[#292929]/30"
                >
                  <td className="px-4 py-2.5 tabular-nums text-[#A1A1A1]">
                    {idx + 1}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-white">
                    {perm.label}
                  </td>
                  <td className="px-4 py-2.5 text-[11px] text-[#22D3EE]">
                    {perm.featureKey}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <span className="inline-flex items-center justify-center gap-1 text-[#FF6600]">
                      <input
                        type="checkbox"
                        checked
                        disabled
                        readOnly
                        aria-label={`${perm.featureKey} admin (locked)`}
                        className="h-4 w-4 accent-[#FF6600] opacity-60"
                      />
                      <Lock className="h-3 w-3" />
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={perm.lead}
                      disabled={togglePermMutation.isPending}
                      aria-label={`${perm.featureKey} lead`}
                      onChange={(e) =>
                        togglePermMutation.mutate({
                          featureKey: perm.featureKey,
                          lead: e.target.checked,
                          operator: perm.operator,
                        })
                      }
                      className="h-5 w-5 cursor-pointer accent-[#22D3EE]"
                    />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={perm.operator}
                      disabled={togglePermMutation.isPending}
                      aria-label={`${perm.featureKey} operator`}
                      onChange={(e) =>
                        togglePermMutation.mutate({
                          featureKey: perm.featureKey,
                          lead: perm.lead,
                          operator: e.target.checked,
                        })
                      }
                      className="h-5 w-5 cursor-pointer accent-[#34D399]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TerminalPanel>

      {/* Create User Modal */}
      <Modal
        open={createUserOpen}
        title="Provision User Account"
        subtitle="DIRECT VERIFIED ACCOUNT"
        onClose={() => setCreateUserOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createUserMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Display Name *
            </label>
            <input
              required
              minLength={2}
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Email *
            </label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Password (min 8 chars) *
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Role
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              <option value="operator">Operator</option>
              <option value="lead">Lead</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          {employeesQuery.data && employeesQuery.data.length > 0 && (
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Link Employee (optional)
              </label>
              <select
                value={newEmployeeId}
                onChange={(e) => setNewEmployeeId(e.target.value)}
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
              >
                <option value="">None</option>
                {employeesQuery.data.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeCode} — {emp.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateUserOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createUserMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              Create User
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
