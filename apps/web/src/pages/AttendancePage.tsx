import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  Delete,
  KeyRound,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';
import {
  DEFAULT_FACTORY_TIMEZONE,
  validateShiftDuration,
  type EmployeeStatus,
} from '@cnc/shared';
import { AuthImage } from '../components/AuthImage';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Modal } from '../components/Modal';
import { StatusPill } from '../components/StatusPill';
import { TerminalPanel } from '../components/TerminalPanel';
import { useToast } from '../components/ToastProvider';
import { ApiError, apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type {
  AttendanceRecordWithRelations,
  AttendanceSummaryResponse,
  EmployeeDto,
  MachineWithRelations,
  RosterEmployee,
  ShiftWithAssignments,
} from '../lib/types';

type TopTab = 'station' | 'directory' | 'shifts';
type ClockMode = 'pin' | 'qr' | 'supervisor';

function formatIstTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: DEFAULT_FACTORY_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return '—';
  }
}

function formatDuration(clockIn: string, clockOut: string | null): string {
  if (!clockOut) return 'ON SITE';
  const diffMin = Math.max(
    0,
    Math.round((new Date(clockOut).getTime() - new Date(clockIn).getTime()) / 60000),
  );
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function QrScannerBox({
  active,
  onScan,
  onSwitchToPin,
}: {
  active: boolean;
  onScan: (token: string) => void;
  onSwitchToPin: () => void;
}) {
  const isSecure = typeof window !== 'undefined' && window.isSecureContext;
  const scannerId = 'cnc-qr-reader-container';
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState('');
  const lastScanRef = useRef<string>('');
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!active || !isSecure) return;
    let disposed = false;

    const startScanner = async () => {
      setCameraError(null);
      try {
        const instance = new Html5Qrcode(scannerId);
        scannerRef.current = instance;
        await instance.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            const trimmed = decodedText.trim();
            if (!trimmed || trimmed === lastScanRef.current) return;
            lastScanRef.current = trimmed;
            setManualToken(trimmed);
            onScanRef.current(trimmed);
            window.setTimeout(() => {
              lastScanRef.current = '';
            }, 3000);
          },
          () => {
            // Ignore per-frame decode misses
          },
        );
      } catch (err) {
        if (!disposed) {
          setCameraError(
            err instanceof Error
              ? err.message
              : 'Camera unavailable or permission denied.',
          );
        }
      }
    };

    void startScanner();

    return () => {
      disposed = true;
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) {
        inst
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              inst.clear();
            } catch {
              // ignore cleanup errors
            }
          });
      }
    };
  }, [active, isSecure]);

  return (
    <div className="space-y-4">
      {!isSecure ? (
        <div
          data-testid="insecure-camera-notice"
          className="border border-[#FF6600]/40 bg-[#FF6600]/10 p-4 text-xs text-white"
        >
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF6600]">
            Insecure Origin Camera Restriction
          </div>
          <p className="mt-1.5 text-[#A1A1A1]">
            Browsers disable live camera access on insecure HTTP LAN origins. Use the
            Android APK, desktop app, HTTPS URL, or <strong className="text-white">localhost</strong> for camera scanning — or use a USB/Bluetooth barcode scanner or Operator PIN pad below.
          </p>
          <button
            type="button"
            onClick={onSwitchToPin}
            className="mt-3 min-h-[44px] border border-[#FF6600]/50 bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#FF6600] hover:bg-[#FF6600]/20"
          >
            Switch to Operator PIN Pad
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            id={scannerId}
            className="min-h-[240px] overflow-hidden border border-[#333333] bg-[#151515]"
          />
          {cameraError && (
            <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
              Camera notice: {cameraError} — you can paste or scan via USB scanner below.
            </div>
          )}
        </div>
      )}

      <div>
        <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
          Manual / USB Scanner QR Token
        </label>
        <input
          type="text"
          value={manualToken}
          onChange={(e) => setManualToken(e.target.value)}
          placeholder="Scan badge or paste QR token..."
          className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white placeholder:text-[#A1A1A1]/60 focus:border-[#FF6600] focus:outline-none"
        />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={!manualToken.trim()}
            onClick={() => onScan(`in::${manualToken.trim()}`)}
            className="flex min-h-[44px] items-center justify-center gap-2 bg-[#34D399] px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#151515] hover:bg-[#34D399]/90 disabled:opacity-40"
          >
            <LogIn className="h-4 w-4" />
            QR Clock In
          </button>
          <button
            type="button"
            disabled={!manualToken.trim()}
            onClick={() => onScan(`out::${manualToken.trim()}`)}
            className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90 disabled:opacity-40"
          >
            <LogOut className="h-4 w-4" />
            QR Clock Out
          </button>
        </div>
      </div>
    </div>
  );
}

interface EmployeeFormState {
  employeeCode: string;
  fullName: string;
  jobTitle: string;
  shiftId: string;
  certification: string;
  hourlyRate: string;
  overtimeRate: string;
  assignedMachineId: string;
  pin: string;
  status: EmployeeStatus;
}

const EMPTY_EMP_FORM: EmployeeFormState = {
  employeeCode: '',
  fullName: '',
  jobTitle: '',
  shiftId: '',
  certification: '',
  hourlyRate: '',
  overtimeRate: '',
  assignedMachineId: '',
  pin: '',
  status: 'absent',
};

interface ShiftFormState {
  name: string;
  startTime: string;
  endTime: string;
  status: 'active' | 'inactive';
}

const EMPTY_SHIFT_FORM: ShiftFormState = {
  name: '',
  startTime: '06:00',
  endTime: '14:00',
  status: 'active',
};

export function AttendancePage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const pushToast = (tone: 'success' | 'error' | 'info', message: string) =>
    notify(message, tone);
  const queryClient = useQueryClient();

  const canPin = can('operator_pin_access');
  const canStaff = can('staff_management');
  const canAddEmp = can('add_new_employee');
  const canDir = can('employee_access_directory');
  const canShifts = can('edit_shift_configuration');
  const canResetAuth = can('biometric_facial_auth');

  const [topTab, setTopTab] = useState<TopTab>('station');
  const [clockMode, setClockMode] = useState<ClockMode>(
    canPin ? 'pin' : canStaff ? 'supervisor' : 'pin',
  );

  // Station state
  const [selectedShiftFilter, setSelectedShiftFilter] = useState<string>('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [clockNotes, setClockNotes] = useState('');
  const [supEmployeeId, setSupEmployeeId] = useState('');
  const [supShiftId, setSupShiftId] = useState('');
  const [clockError, setClockError] = useState<{
    status: number;
    message: string;
    retryAfterSeconds?: number;
  } | null>(null);
  const [clockSuccess, setClockSuccess] = useState<string | null>(null);

  // History state
  const [historyShiftId, setHistoryShiftId] = useState<string>('');
  const [showAllHistory, setShowAllHistory] = useState(false);

  // Directory modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeDto | null>(null);
  const [empForm, setEmpForm] = useState<EmployeeFormState>(EMPTY_EMP_FORM);
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<EmployeeDto | null>(null);
  const [resetPinTarget, setResetPinTarget] = useState<EmployeeDto | null>(null);
  const [newPinValue, setNewPinValue] = useState('');
  const [qrBadgeTarget, setQrBadgeTarget] = useState<EmployeeDto | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Shift modals
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftWithAssignments | null>(null);
  const [shiftForm, setShiftForm] = useState<ShiftFormState>(EMPTY_SHIFT_FORM);
  const [deleteShiftTarget, setDeleteShiftTarget] =
    useState<ShiftWithAssignments | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignShiftId, setAssignShiftId] = useState('');
  const [assignEmpId, setAssignEmpId] = useState('');
  const [assignMachineId, setAssignMachineId] = useState('');

  // Queries
  const summaryQuery = useQuery({
    queryKey: ['attendance', 'summary'],
    queryFn: () =>
      apiClient.get<AttendanceSummaryResponse>('/api/attendance/summary'),
  });

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts'],
    queryFn: () => apiClient.get<ShiftWithAssignments[]>('/api/attendance/shifts'),
  });

  const rosterQuery = useQuery({
    queryKey: ['attendance', 'roster'],
    queryFn: () => apiClient.get<RosterEmployee[]>('/api/attendance/roster'),
    enabled: canPin,
  });

  const employeesQuery = useQuery({
    queryKey: ['attendance', 'employees'],
    queryFn: () => apiClient.get<EmployeeDto[]>('/api/attendance/employees'),
    enabled: canDir,
  });

  const machinesQuery = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiClient.get<MachineWithRelations[]>('/api/machines'),
    enabled: can('machine_monitor'),
  });

  const activeShifts = useMemo(
    () => (shiftsQuery.data ?? []).filter((s) => s.status === 'active'),
    [shiftsQuery.data],
  );

  // Default history shift tab to active shift or first shift
  useEffect(() => {
    if (!historyShiftId && (shiftsQuery.data?.length ?? 0) > 0) {
      const preferred =
        summaryQuery.data?.activeShift?.id ?? shiftsQuery.data?.[0]?.id ?? '';
      setHistoryShiftId(preferred);
    }
  }, [historyShiftId, shiftsQuery.data, summaryQuery.data?.activeShift?.id]);

  useEffect(() => {
    if (!selectedShiftFilter && summaryQuery.data?.activeShift?.id) {
      setSelectedShiftFilter(summaryQuery.data.activeShift.id);
      setSupShiftId(summaryQuery.data.activeShift.id);
    }
  }, [selectedShiftFilter, summaryQuery.data?.activeShift?.id]);

  const historyQuery = useQuery({
    queryKey: ['attendance', 'history', historyShiftId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (historyShiftId) params.set('shiftId', historyShiftId);
      params.set('limit', '100');
      return apiClient.get<AttendanceRecordWithRelations[]>(
        `/api/attendance/history?${params.toString()}`,
      );
    },
  });

  // QR Badge image generator
  useEffect(() => {
    if (!qrBadgeTarget) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qrBadgeTarget.qrToken, {
      width: 240,
      margin: 2,
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qrBadgeTarget]);

  const shiftMap = useMemo(
    () => new Map((shiftsQuery.data ?? []).map((s) => [s.id, s])),
    [shiftsQuery.data],
  );
  const machineMap = useMemo(
    () => new Map((machinesQuery.data ?? []).map((m) => [m.id, m])),
    [machinesQuery.data],
  );

  const selectableEmployees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    status: EmployeeStatus;
  }> = useMemo(() => {
    if (employeesQuery.data && employeesQuery.data.length > 0) {
      return employeesQuery.data;
    }
    return rosterQuery.data ?? [];
  }, [employeesQuery.data, rosterQuery.data]);

  const invalidateAttendance = () => {
    void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const clockMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient.post<{
        action: 'in' | 'out';
        employee: EmployeeDto;
      }>('/api/attendance/clock', payload),
    onSuccess: (res) => {
      setClockError(null);
      const label = res.action === 'in' ? 'CLOCKED IN' : 'CLOCKED OUT';
      const msg = `${res.employee.employeeCode} (${res.employee.fullName}) ${label}`;
      setClockSuccess(msg);
      setPinInput('');
      setClockNotes('');
      pushToast('success', msg);
      invalidateAttendance();
    },
    onError: (err) => {
      setClockSuccess(null);
      if (err instanceof ApiError) {
        let message = err.message;
        if (err.status === 409) {
          message = 'Already clocked in — close the open shift record before clocking in again.';
        } else if (err.status === 404) {
          message = 'No open shift record found to clock out.';
        } else if (err.status === 429) {
          const secs = err.retryAfterSeconds ?? 900;
          message = `Rate limit lockout active. Retry after ${secs}s.`;
        }
        setClockError({
          status: err.status,
          message,
          retryAfterSeconds: err.retryAfterSeconds,
        });
        pushToast('error', message);
      } else {
        setClockError({ status: 500, message: 'Clock request failed.' });
        pushToast('error', 'Clock request failed.');
      }
    },
  });

  const handlePinClock = (action: 'in' | 'out') => {
    const code = employeeCode.trim().toUpperCase();
    if (!code || !pinInput.trim()) {
      setClockError({
        status: 400,
        message: 'Select/enter an employee code and numeric PIN.',
      });
      return;
    }
    clockMutation.mutate({
      method: 'pin',
      employeeCode: code,
      pin: pinInput.trim(),
      action,
      ...(clockNotes.trim() ? { notes: clockNotes.trim() } : {}),
    });
  };

  const handleQrScan = (rawValue: string) => {
    let action: 'in' | 'out' | 'toggle' = 'toggle';
    let token = rawValue;
    if (rawValue.startsWith('in::')) {
      action = 'in';
      token = rawValue.slice(4);
    } else if (rawValue.startsWith('out::')) {
      action = 'out';
      token = rawValue.slice(5);
    }
    if (!token.trim()) return;
    clockMutation.mutate({
      method: 'qr',
      qrToken: token.trim(),
      action,
      ...(clockNotes.trim() ? { notes: clockNotes.trim() } : {}),
    });
  };

  const handleSupervisorClock = (action: 'in' | 'out') => {
    if (!supEmployeeId) {
      setClockError({ status: 400, message: 'Select an employee first.' });
      return;
    }
    clockMutation.mutate({
      method: 'supervisor',
      employeeId: supEmployeeId,
      action,
      ...(action === 'in' && supShiftId ? { shiftId: supShiftId } : {}),
      ...(clockNotes.trim() ? { notes: clockNotes.trim() } : {}),
    });
  };

  // Employee CRUD mutations
  const saveEmpMutation = useMutation({
    mutationFn: () => {
      const base = {
        employeeCode: empForm.employeeCode.trim().toUpperCase(),
        fullName: empForm.fullName.trim(),
        jobTitle: empForm.jobTitle.trim(),
        shiftId: empForm.shiftId || null,
        certification: empForm.certification.trim() || null,
        hourlyRate: empForm.hourlyRate ? Number(empForm.hourlyRate) : null,
        overtimeRate: empForm.overtimeRate ? Number(empForm.overtimeRate) : null,
        assignedMachineId: empForm.assignedMachineId || null,
        ...(empForm.pin.trim() ? { pin: empForm.pin.trim() } : {}),
      };
      if (editingEmp) {
        return apiClient.patch<EmployeeDto>(
          `/api/attendance/employees/${editingEmp.id}`,
          { ...base, status: empForm.status },
        );
      }
      return apiClient.post<EmployeeDto>('/api/attendance/employees', base);
    },
    onSuccess: () => {
      pushToast('success', editingEmp ? 'Employee updated.' : 'Employee added.');
      setEmpModalOpen(false);
      setEditingEmp(null);
      setEmpForm(EMPTY_EMP_FORM);
      invalidateAttendance();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to save employee.');
    },
  });

  const deleteEmpMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ ok: boolean }>(`/api/attendance/employees/${id}`),
    onSuccess: () => {
      pushToast('success', 'Employee removed.');
      setDeleteEmpTarget(null);
      invalidateAttendance();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to delete employee.');
    },
  });

  const resetPinMutation = useMutation({
    mutationFn: ({ id, pin }: { id: string; pin: string }) =>
      apiClient.post<EmployeeDto>(`/api/attendance/employees/${id}/reset-pin`, { pin }),
    onSuccess: () => {
      pushToast('success', 'PIN reset successfully.');
      setResetPinTarget(null);
      setNewPinValue('');
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'PIN reset failed.');
    },
  });

  const regenerateQrMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post<EmployeeDto>(`/api/attendance/employees/${id}/qr-regenerate`),
    onSuccess: (updated) => {
      pushToast('success', `QR token regenerated for ${updated.employeeCode}.`);
      invalidateAttendance();
      if (qrBadgeTarget?.id === updated.id) {
        setQrBadgeTarget(updated);
      }
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'QR regeneration failed.');
    },
  });

  // Shift CRUD mutations
  const shiftDurationCheck = validateShiftDuration(
    shiftForm.startTime,
    shiftForm.endTime,
  );

  const saveShiftMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        status: shiftForm.status,
      };
      if (editingShift) {
        return apiClient.patch<ShiftWithAssignments>(
          `/api/attendance/shifts/${editingShift.id}`,
          payload,
        );
      }
      return apiClient.post<ShiftWithAssignments>('/api/attendance/shifts', payload);
    },
    onSuccess: () => {
      pushToast('success', editingShift ? 'Shift updated.' : 'Shift created.');
      setShiftModalOpen(false);
      setEditingShift(null);
      setShiftForm(EMPTY_SHIFT_FORM);
      invalidateAttendance();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Shift save failed.');
    },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ ok: boolean }>(`/api/attendance/shifts/${id}`),
    onSuccess: () => {
      pushToast('success', 'Shift deleted.');
      setDeleteShiftTarget(null);
      invalidateAttendance();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Shift delete failed.');
    },
  });

  const assignShiftMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/api/attendance/shifts/assign', {
        shiftId: assignShiftId,
        employeeId: assignEmpId,
        machineId: assignMachineId || null,
      }),
    onSuccess: () => {
      pushToast('success', 'Operator assigned to shift.');
      setAssignModalOpen(false);
      invalidateAttendance();
    },
    onError: (err) => {
      pushToast('error', err instanceof ApiError ? err.message : 'Assignment failed.');
    },
  });

  const historyRows = historyQuery.data ?? [];
  const visibleHistoryRows = showAllHistory ? historyRows : historyRows.slice(0, 5);
  const summary = summaryQuery.data;

  const openEditEmployee = (emp: EmployeeDto) => {
    setEditingEmp(emp);
    setEmpForm({
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      jobTitle: emp.jobTitle,
      shiftId: emp.shiftId ?? '',
      certification: emp.certification ?? '',
      hourlyRate: emp.hourlyRate !== null ? String(emp.hourlyRate) : '',
      overtimeRate: emp.overtimeRate !== null ? String(emp.overtimeRate) : '',
      assignedMachineId: emp.assignedMachineId ?? '',
      pin: '',
      status: emp.status,
    });
    setEmpModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
            Tooling &amp; Resources // Workforce Terminal
          </div>
          <h1 className="text-2xl font-bold tracking-wider text-white sm:text-[28px]">
            Attendance &amp; Shifts
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTopTab('station')}
            className={`min-h-[44px] border px-4 text-xs uppercase tracking-[0.14em] ${
              topTab === 'station'
                ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
            }`}
          >
            Clock Station
          </button>
          {canDir && (
            <button
              type="button"
              onClick={() => setTopTab('directory')}
              className={`min-h-[44px] border px-4 text-xs uppercase tracking-[0.14em] ${
                topTab === 'directory'
                  ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                  : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
              }`}
            >
              Employee Directory
            </button>
          )}
          {canShifts && (
            <button
              type="button"
              onClick={() => setTopTab('shifts')}
              className={`min-h-[44px] border px-4 text-xs uppercase tracking-[0.14em] ${
                topTab === 'shifts'
                  ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                  : 'border-[#333333] bg-[#1C1C1C] text-[#A1A1A1] hover:text-white'
              }`}
            >
              Shift Management
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TerminalPanel className="p-4" brackets>
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            On Site Now
          </div>
          <div className="mt-1 text-2xl font-bold text-[#34D399]">
            {summary?.counts.onSite ?? 0}
          </div>
        </TerminalPanel>
        <TerminalPanel className="p-4">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Clocked Out
          </div>
          <div className="mt-1 text-2xl font-bold text-white">
            {summary?.counts.clockedOut ?? 0}
          </div>
        </TerminalPanel>
        <TerminalPanel className="p-4">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Absent
          </div>
          <div className="mt-1 text-2xl font-bold text-[#F87171]">
            {summary?.counts.absent ?? 0}
          </div>
        </TerminalPanel>
        <TerminalPanel className="p-4">
          <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
            Active Shift
          </div>
          <div className="mt-1 text-base font-bold text-[#FF6600]">
            {summary?.activeShift?.name ?? 'OFF SHIFT'}
          </div>
          <div className="text-[11px] text-[#A1A1A1]">
            {summary?.activeShift
              ? `${summary.activeShift.startTime}–${summary.activeShift.endTime}`
              : summary?.date ?? ''}
          </div>
        </TerminalPanel>
      </div>

      {/* TAB 1: CLOCK STATION */}
      {topTab === 'station' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Check-In / Check-Out Station */}
          <TerminalPanel className="p-5 lg:col-span-5" brackets>
            <div className="mb-4 flex items-center justify-between border-b border-[#333333] pb-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
                  Terminal Kiosk
                </div>
                <h2 className="text-base font-bold uppercase tracking-wider">
                  Check-In / Check-Out
                </h2>
              </div>
              <select
                aria-label="Active shift selector"
                value={selectedShiftFilter}
                onChange={(e) => {
                  setSelectedShiftFilter(e.target.value);
                  setSupShiftId(e.target.value);
                }}
                className="min-h-[40px] border border-[#333333] bg-[#292929] px-2.5 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              >
                {activeShifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </select>
            </div>

            {/* Mode Tabs */}
            <div className="mb-4 flex flex-wrap gap-2">
              {canPin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setClockMode('pin');
                      setClockError(null);
                    }}
                    className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border px-3 text-xs uppercase tracking-[0.12em] ${
                      clockMode === 'pin'
                        ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                        : 'border-[#333333] bg-[#292929] text-[#A1A1A1]'
                    }`}
                  >
                    <KeyRound className="h-4 w-4" />
                    Operator PIN
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClockMode('qr');
                      setClockError(null);
                    }}
                    className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border px-3 text-xs uppercase tracking-[0.12em] ${
                      clockMode === 'qr'
                        ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                        : 'border-[#333333] bg-[#292929] text-[#A1A1A1]'
                    }`}
                  >
                    <QrCode className="h-4 w-4" />
                    QR Badge
                  </button>
                </>
              )}
              {canStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setClockMode('supervisor');
                    setClockError(null);
                  }}
                  className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border px-3 text-xs uppercase tracking-[0.12em] ${
                    clockMode === 'supervisor'
                      ? 'border-[#FF6600] bg-[#FF6600]/15 font-semibold text-[#FF6600]'
                      : 'border-[#333333] bg-[#292929] text-[#A1A1A1]'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  Supervisor
                </button>
              )}
            </div>

            {clockError && (
              <div
                role="alert"
                data-testid="attendance-error-banner"
                className="mb-4 border border-[#F87171]/50 bg-[#F87171]/10 px-3 py-2.5 text-xs text-[#F87171]"
              >
                <span className="font-bold">HTTP {clockError.status}: </span>
                {clockError.message}
              </div>
            )}

            {clockSuccess && (
              <div className="mb-4 border border-[#34D399]/50 bg-[#34D399]/10 px-3 py-2.5 text-xs text-[#34D399]">
                {clockSuccess}
              </div>
            )}

            {/* Operator PIN Pad */}
            {clockMode === 'pin' && canPin && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Select Operator
                  </label>
                  <select
                    aria-label="Select employee from roster"
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  >
                    <option value="">-- Choose Operator --</option>
                    {(rosterQuery.data ?? []).map((emp) => (
                      <option key={emp.id} value={emp.employeeCode}>
                        {emp.employeeCode} — {emp.fullName} ({emp.status.replace('_', ' ')})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                      Employee Code
                    </label>
                    <input
                      type="text"
                      value={employeeCode}
                      onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                      placeholder="OP-4202"
                      className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                      PIN
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      aria-label="Operator PIN"
                      value={pinInput}
                      onChange={(e) =>
                        setPinInput(e.target.value.replace(/\D/g, '').slice(0, 8))
                      }
                      placeholder="••••"
                      className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-center text-lg tracking-[0.3em] text-white focus:border-[#FF6600] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Numeric Touch Keypad */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'DEL'].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === 'CLR') setPinInput('');
                          else if (key === 'DEL')
                            setPinInput((prev) => prev.slice(0, -1));
                          else setPinInput((prev) => (prev + key).slice(0, 8));
                        }}
                        className="flex min-h-[48px] items-center justify-center border border-[#333333] bg-[#292929] text-sm font-bold text-white hover:border-[#FF6600] active:bg-[#FF6600]/20"
                      >
                        {key === 'DEL' ? <Delete className="h-4 w-4" /> : key}
                      </button>
                    ),
                  )}
                </div>

                <input
                  type="text"
                  value={clockNotes}
                  onChange={(e) => setClockNotes(e.target.value)}
                  placeholder="Optional note..."
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white placeholder:text-[#A1A1A1]/60 focus:border-[#FF6600] focus:outline-none"
                />

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={clockMutation.isPending}
                    onClick={() => handlePinClock('in')}
                    className="flex min-h-[48px] items-center justify-center gap-2 bg-[#34D399] px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#151515] hover:bg-[#34D399]/90 disabled:opacity-50"
                  >
                    <LogIn className="h-4 w-4" />
                    Clock In
                  </button>
                  <button
                    type="button"
                    disabled={clockMutation.isPending}
                    onClick={() => handlePinClock('out')}
                    className="flex min-h-[48px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Clock Out
                  </button>
                </div>
              </div>
            )}

            {/* QR Badge Mode */}
            {clockMode === 'qr' && canPin && (
              <QrScannerBox
                active={topTab === 'station' && clockMode === 'qr'}
                onScan={handleQrScan}
                onSwitchToPin={() => setClockMode('pin')}
              />
            )}

            {/* Supervisor Override Mode */}
            {clockMode === 'supervisor' && canStaff && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Employee
                  </label>
                  <select
                    aria-label="Supervisor employee select"
                    value={supEmployeeId}
                    onChange={(e) => setSupEmployeeId(e.target.value)}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  >
                    <option value="">-- Select Employee --</option>
                    {selectableEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.employeeCode} — {emp.fullName} ({emp.status.replace('_', ' ')})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Target Shift (for Clock-In)
                  </label>
                  <select
                    value={supShiftId}
                    onChange={(e) => setSupShiftId(e.target.value)}
                    className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                  >
                    {activeShifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime}–{s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={clockNotes}
                  onChange={(e) => setClockNotes(e.target.value)}
                  placeholder="Supervisor override note..."
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={clockMutation.isPending}
                    onClick={() => handleSupervisorClock('in')}
                    className="flex min-h-[48px] items-center justify-center gap-2 bg-[#34D399] px-4 text-xs font-bold uppercase tracking-[0.14em] text-[#151515] hover:bg-[#34D399]/90 disabled:opacity-50"
                  >
                    <LogIn className="h-4 w-4" />
                    Override In
                  </button>
                  <button
                    type="button"
                    disabled={clockMutation.isPending}
                    onClick={() => handleSupervisorClock('out')}
                    className="flex min-h-[48px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Override Out
                  </button>
                </div>
              </div>
            )}
          </TerminalPanel>

          {/* Right: Present Operators + Shift History */}
          <div className="space-y-5 lg:col-span-7">
            {/* Present Operators Grid */}
            <TerminalPanel className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-[#34D399]">
                    Live Floor Roster
                  </div>
                  <h2 className="text-base font-bold uppercase tracking-wider">
                    Present Operators ({summary?.presentOperators.length ?? 0})
                  </h2>
                </div>
                <Users className="h-5 w-5 text-[#34D399]" />
              </div>

              {(summary?.presentOperators.length ?? 0) === 0 ? (
                <div className="border border-dashed border-[#333333] p-6 text-center text-xs text-[#A1A1A1]">
                  No operators currently clocked on site.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {summary?.presentOperators.map((op) => {
                    const shift = op.shiftId ? shiftMap.get(op.shiftId) : undefined;
                    const machine = op.assignedMachineId
                      ? machineMap.get(op.assignedMachineId)
                      : undefined;
                    return (
                      <div
                        key={op.id}
                        className="flex items-center gap-3 border border-[#333333] bg-[#292929]/50 p-3"
                      >
                        <div className="h-11 w-11 shrink-0 overflow-hidden border border-[#333333] bg-[#151515]">
                          {op.resolvedPhotoUrl ? (
                            <AuthImage
                              src={op.resolvedPhotoUrl}
                              alt={op.fullName}
                              className="h-full w-full object-cover"
                              onRefreshUrl={() => summaryQuery.refetch()}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-xs font-bold text-[#FF6600]">
                              {op.fullName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-white">
                              {op.fullName}
                            </span>
                            <StatusPill status="on_site" label="ON SITE" />
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#A1A1A1]">
                            {op.employeeCode} · {shift?.name ?? 'Unassigned'}
                          </div>
                          <div className="mt-0.5 flex items-center gap-3 text-[10px] text-[#A1A1A1]">
                            <span>Machine: {machine?.machineCode ?? '—'}</span>
                            <span className="text-[#22D3EE]">
                              In: {formatIstTime(op.clockInTime)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TerminalPanel>

            {/* Shift History Card */}
            <TerminalPanel className="p-5">
              <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                    Timeclock Audit
                  </div>
                  <h2 className="text-base font-bold uppercase tracking-wider">
                    Shift History
                  </h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(shiftsQuery.data ?? []).map((shift) => (
                    <button
                      key={shift.id}
                      type="button"
                      onClick={() => {
                        setHistoryShiftId(shift.id);
                        setShowAllHistory(false);
                      }}
                      className={`min-h-[36px] border px-3 text-[10px] font-semibold uppercase tracking-[0.14em] ${
                        historyShiftId === shift.id
                          ? 'border-[#FF6600] bg-[#FF6600]/15 text-[#FF6600]'
                          : 'border-[#333333] bg-[#292929] text-[#A1A1A1] hover:text-white'
                      }`}
                    >
                      {shift.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#333333] text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Operator</th>
                      <th className="px-3 py-2.5">Clock In</th>
                      <th className="px-3 py-2.5">Clock Out</th>
                      <th className="px-3 py-2.5 text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleHistoryRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-6 text-center text-[#A1A1A1]"
                        >
                          No attendance records for this shift yet.
                        </td>
                      </tr>
                    ) : (
                      visibleHistoryRows.map((rec) => (
                        <tr
                          key={rec.id}
                          className="border-b border-[#333333]/60 hover:bg-[#292929]/40"
                        >
                          <td className="px-3 py-2.5 tabular-nums text-[#A1A1A1]">
                            {rec.shiftDate}
                          </td>
                          <td className="px-3 py-2.5 text-white">
                            <span className="font-semibold">
                              {rec.employee.fullName}
                            </span>
                            <span className="ml-1.5 text-[10px] text-[#A1A1A1]">
                              {rec.employee.employeeCode}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-[#34D399]">
                            {formatIstTime(rec.clockIn)}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-[#A1A1A1]">
                            {rec.clockOut ? formatIstTime(rec.clockOut) : 'OPEN'}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-white">
                            {formatDuration(rec.clockIn, rec.clockOut)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {historyRows.length > 5 && (
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAllHistory((v) => !v)}
                    className="min-h-[38px] border border-[#333333] bg-[#292929] px-3 text-[10px] uppercase tracking-[0.16em] text-[#FF6600] hover:border-[#FF6600]"
                  >
                    {showAllHistory
                      ? 'Show less'
                      : `View all (${historyRows.length})`}
                  </button>
                </div>
              )}
            </TerminalPanel>
          </div>
        </div>
      )}

      {/* TAB 2: EMPLOYEE DIRECTORY */}
      {topTab === 'directory' && canDir && (
        <TerminalPanel className="p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-[#FF6600]">
                Staff Records
              </div>
              <h2 className="text-base font-bold uppercase tracking-wider">
                Employee Directory ({employeesQuery.data?.length ?? 0})
              </h2>
            </div>
            {canAddEmp && (
              <button
                type="button"
                onClick={() => {
                  setEditingEmp(null);
                  setEmpForm(EMPTY_EMP_FORM);
                  setEmpModalOpen(true);
                }}
                className="flex min-h-[44px] items-center justify-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
              >
                <UserPlus className="h-4 w-4" />
                Add Employee
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#333333] text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                  <th className="px-3 py-2.5">Employee</th>
                  <th className="px-3 py-2.5">Title &amp; Cert</th>
                  <th className="px-3 py-2.5">Shift</th>
                  <th className="px-3 py-2.5">Machine</th>
                  <th className="px-3 py-2.5">Rates</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(employeesQuery.data ?? []).map((emp) => {
                  const shift = emp.shiftId ? shiftMap.get(emp.shiftId) : undefined;
                  const machine = emp.assignedMachineId
                    ? machineMap.get(emp.assignedMachineId)
                    : undefined;
                  return (
                    <tr
                      key={emp.id}
                      className="border-b border-[#333333]/60 hover:bg-[#292929]/40"
                    >
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-9 shrink-0 overflow-hidden border border-[#333333] bg-[#151515]">
                            {emp.resolvedPhotoUrl ? (
                              <AuthImage
                                src={emp.resolvedPhotoUrl}
                                alt={emp.fullName}
                                className="h-full w-full object-cover"
                                onRefreshUrl={() => employeesQuery.refetch()}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-[#FF6600]">
                                {emp.fullName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-white">{emp.fullName}</div>
                            <div className="text-[10px] text-[#A1A1A1]">
                              {emp.employeeCode}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-white">{emp.jobTitle}</div>
                        <div className="text-[10px] text-[#A1A1A1]">
                          {emp.certification ?? '—'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#A1A1A1]">
                        {shift?.name ?? '—'}
                      </td>
                      <td className="px-3 py-3 text-[#A1A1A1]">
                        {machine?.machineCode ?? '—'}
                      </td>
                      <td className="px-3 py-3 tabular-nums text-[#A1A1A1]">
                        {emp.hourlyRate !== null ? `$${emp.hourlyRate}/h` : '—'}
                        {emp.overtimeRate !== null ? ` (OT $${emp.overtimeRate})` : ''}
                      </td>
                      <td className="px-3 py-3">
                        <StatusPill status={emp.status} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQrBadgeTarget(emp)}
                            title="Printable QR Badge"
                            className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#22D3EE] hover:border-[#22D3EE]"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                          {canResetAuth && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPinTarget(emp);
                                  setNewPinValue('');
                                }}
                                title="Reset PIN"
                                className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#FF6600] hover:border-[#FF6600]"
                              >
                                <KeyRound className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => regenerateQrMutation.mutate(emp.id)}
                                title="Regenerate QR Token"
                                className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-[#34D399] hover:border-[#34D399]"
                              >
                                <RefreshCw className="h-4 w-4" />
                              </button>
                            </>
                          )}
                          {canStaff && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditEmployee(emp)}
                                title="Edit employee"
                                className="flex h-9 w-9 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteEmpTarget(emp)}
                                title="Delete employee"
                                className="flex h-9 w-9 items-center justify-center border border-[#DC2626]/40 bg-[#DC2626]/10 text-[#F87171] hover:bg-[#DC2626]/20"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </TerminalPanel>
      )}

      {/* TAB 3: SHIFT MANAGEMENT */}
      {topTab === 'shifts' && canShifts && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold uppercase tracking-wider text-white">
                Configured Shifts (Max 480 Min / 8 Hrs)
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAssignShiftId(shiftsQuery.data?.[0]?.id ?? '');
                  setAssignEmpId(selectableEmployees[0]?.id ?? '');
                  setAssignMachineId('');
                  setAssignModalOpen(true);
                }}
                className="flex min-h-[44px] items-center gap-2 border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white hover:border-[#FF6600]"
              >
                <Users className="h-4 w-4 text-[#22D3EE]" />
                Assign Operator
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingShift(null);
                  setShiftForm(EMPTY_SHIFT_FORM);
                  setShiftModalOpen(true);
                }}
                className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90"
              >
                <Plus className="h-4 w-4" />
                Add Shift
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(shiftsQuery.data ?? []).map((shift) => {
              const duration = validateShiftDuration(shift.startTime, shift.endTime);
              return (
                <TerminalPanel key={shift.id} className="p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-bold text-white">{shift.name}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#22D3EE]">
                        <Clock className="h-3.5 w-3.5" />
                        {shift.startTime} – {shift.endTime} ({duration.durationMinutes ?? '?'} min)
                      </div>
                    </div>
                    <StatusPill status={shift.status} />
                  </div>

                  <div className="mt-4 border-t border-[#333333] pt-3">
                    <div className="mb-1.5 text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                      Assigned Operators ({shift.shiftAssignments.length})
                    </div>
                    {shift.shiftAssignments.length === 0 ? (
                      <div className="text-xs text-[#A1A1A1]">No operators assigned.</div>
                    ) : (
                      <ul className="space-y-1 text-xs">
                        {shift.shiftAssignments.map((a) => (
                          <li
                            key={a.id}
                            className="flex items-center justify-between text-white"
                          >
                            <span>
                              {a.employee.fullName} ({a.employee.employeeCode})
                            </span>
                            <span className="text-[10px] text-[#A1A1A1]">
                              {a.machine?.machineCode ?? 'Unassigned'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingShift(shift);
                        setShiftForm({
                          name: shift.name,
                          startTime: shift.startTime,
                          endTime: shift.endTime,
                          status: shift.status,
                        });
                        setShiftModalOpen(true);
                      }}
                      className="min-h-[38px] border border-[#333333] bg-[#292929] px-3 text-[10px] uppercase tracking-[0.14em] text-white hover:border-[#FF6600]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteShiftTarget(shift)}
                      className="min-h-[38px] border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 text-[10px] uppercase tracking-[0.14em] text-[#F87171] hover:bg-[#DC2626]/20"
                    >
                      Delete
                    </button>
                  </div>
                </TerminalPanel>
              );
            })}
          </div>
        </div>
      )}

      {/* Employee Add/Edit Modal */}
      <Modal
        open={empModalOpen}
        title={editingEmp ? `Edit ${editingEmp.employeeCode}` : 'Add Employee'}
        subtitle="STAFF DIRECTORY"
        onClose={() => setEmpModalOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveEmpMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Employee Code *
              </label>
              <input
                required
                value={empForm.employeeCode}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, employeeCode: e.target.value }))
                }
                placeholder="OP-4205"
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Full Name *
              </label>
              <input
                required
                value={empForm.fullName}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, fullName: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Job Title *
              </label>
              <input
                required
                value={empForm.jobTitle}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, jobTitle: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Certification
              </label>
              <input
                value={empForm.certification}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, certification: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Shift
              </label>
              <select
                value={empForm.shiftId}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, shiftId: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              >
                <option value="">None</option>
                {(shiftsQuery.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Assigned Machine
              </label>
              <select
                value={empForm.assignedMachineId}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, assignedMachineId: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              >
                <option value="">None</option>
                {(machinesQuery.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.machineCode} — {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Hourly Rate
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={empForm.hourlyRate}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, hourlyRate: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Overtime Rate
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={empForm.overtimeRate}
                onChange={(e) =>
                  setEmpForm((p) => ({ ...p, overtimeRate: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                {editingEmp ? 'New PIN (optional)' : 'PIN (4–8 digits)'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={empForm.pin}
                onChange={(e) =>
                  setEmpForm((p) => ({
                    ...p,
                    pin: e.target.value.replace(/\D/g, '').slice(0, 8),
                  }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            {editingEmp && (
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                  Status
                </label>
                <select
                  value={empForm.status}
                  onChange={(e) =>
                    setEmpForm((p) => ({
                      ...p,
                      status: e.target.value as EmployeeStatus,
                    }))
                  }
                  className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
                >
                  <option value="absent">Absent</option>
                  <option value="on_site">On Site</option>
                  <option value="clocked_out">Clocked Out</option>
                </select>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setEmpModalOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveEmpMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              {saveEmpMutation.isPending ? 'Saving...' : 'Save Employee'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable QR Badge Modal */}
      <Modal
        open={Boolean(qrBadgeTarget)}
        title={`QR Badge — ${qrBadgeTarget?.employeeCode ?? ''}`}
        subtitle="PRINTABLE CREDENTIAL"
        onClose={() => setQrBadgeTarget(null)}
        maxWidthClass="max-w-sm"
      >
        {qrBadgeTarget && (
          <div className="space-y-4 text-center">
            <div className="mx-auto inline-block border border-[#333333] bg-white p-4 text-black">
              <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF6600]">
                CNC COMMAND
              </div>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR badge for ${qrBadgeTarget.fullName}`}
                  className="mx-auto my-2 h-52 w-52"
                />
              ) : (
                <div className="flex h-52 w-52 items-center justify-center text-xs text-black">
                  Generating QR...
                </div>
              )}
              <div className="text-sm font-bold">{qrBadgeTarget.fullName}</div>
              <div className="text-xs font-semibold tracking-wider text-neutral-700">
                {qrBadgeTarget.employeeCode} · {qrBadgeTarget.jobTitle}
              </div>
            </div>
            <div className="truncate text-[10px] text-[#A1A1A1]">
              Token: {qrBadgeTarget.qrToken}
            </div>
            <div className="flex justify-center gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white"
              >
                <Printer className="h-4 w-4" />
                Print Badge
              </button>
              {canResetAuth && (
                <button
                  type="button"
                  onClick={() => regenerateQrMutation.mutate(qrBadgeTarget.id)}
                  className="flex min-h-[44px] items-center gap-2 border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#34D399]"
                >
                  <RefreshCw className="h-4 w-4" />
                  Regenerate
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Reset PIN Modal */}
      <Modal
        open={Boolean(resetPinTarget)}
        title={`Reset PIN — ${resetPinTarget?.employeeCode ?? ''}`}
        subtitle="KIOSK AUTH ADMIN"
        onClose={() => setResetPinTarget(null)}
        maxWidthClass="max-w-sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (resetPinTarget && newPinValue.length >= 4) {
              resetPinMutation.mutate({ id: resetPinTarget.id, pin: newPinValue });
            }
          }}
          className="space-y-4"
        >
          <input
            type="password"
            inputMode="numeric"
            required
            minLength={4}
            maxLength={8}
            value={newPinValue}
            onChange={(e) =>
              setNewPinValue(e.target.value.replace(/\D/g, '').slice(0, 8))
            }
            placeholder="New 4–8 digit PIN"
            className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-center text-lg tracking-[0.3em] text-white focus:border-[#FF6600] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetPinTarget(null)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={newPinValue.length < 4 || resetPinMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              Save PIN
            </button>
          </div>
        </form>
      </Modal>

      {/* Shift Create/Edit Modal */}
      <Modal
        open={shiftModalOpen}
        title={editingShift ? `Edit ${editingShift.name}` : 'Add Shift'}
        subtitle="SHIFT CONFIGURATION"
        onClose={() => setShiftModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!shiftDurationCheck.valid) return;
            saveShiftMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Shift Name *
            </label>
            <input
              required
              value={shiftForm.name}
              onChange={(e) =>
                setShiftForm((p) => ({ ...p, name: e.target.value }))
              }
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                Start Time (HH:MM)
              </label>
              <input
                type="time"
                required
                value={shiftForm.startTime}
                onChange={(e) =>
                  setShiftForm((p) => ({ ...p, startTime: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
                End Time (HH:MM)
              </label>
              <input
                type="time"
                required
                value={shiftForm.endTime}
                onChange={(e) =>
                  setShiftForm((p) => ({ ...p, endTime: e.target.value }))
                }
                className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>
          </div>
          <div
            className={`border px-3 py-2 text-xs ${
              shiftDurationCheck.valid
                ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                : 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]'
            }`}
          >
            {shiftDurationCheck.valid
              ? `Valid duration: ${shiftDurationCheck.durationMinutes} minutes (<= 480 max)`
              : shiftDurationCheck.error ?? 'Duration must be 1..480 minutes.'}
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Status
            </label>
            <select
              value={shiftForm.status}
              onChange={(e) =>
                setShiftForm((p) => ({
                  ...p,
                  status: e.target.value as 'active' | 'inactive',
                }))
              }
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white focus:border-[#FF6600] focus:outline-none"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShiftModalOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!shiftDurationCheck.valid || saveShiftMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-40"
            >
              Save Shift
            </button>
          </div>
        </form>
      </Modal>

      {/* Assign Operator to Shift Modal */}
      <Modal
        open={assignModalOpen}
        title="Assign Operator to Shift"
        subtitle="SHIFT ROUTING"
        onClose={() => setAssignModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!assignShiftId || !assignEmpId) return;
            assignShiftMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Shift
            </label>
            <select
              required
              value={assignShiftId}
              onChange={(e) => setAssignShiftId(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              {(shiftsQuery.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Employee
            </label>
            <select
              required
              value={assignEmpId}
              onChange={(e) => setAssignEmpId(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              {selectableEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employeeCode} — {emp.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-[0.16em] text-[#A1A1A1]">
              Machine (optional)
            </label>
            <select
              value={assignMachineId}
              onChange={(e) => setAssignMachineId(e.target.value)}
              className="min-h-[42px] w-full border border-[#333333] bg-[#292929] px-3 text-xs text-white"
            >
              <option value="">Unassigned</option>
              {(machinesQuery.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.machineCode} — {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={assignShiftMutation.isPending}
              className="min-h-[44px] bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-50"
            >
              Assign
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteEmpTarget)}
        title="Delete Employee"
        message={`Permanently delete ${deleteEmpTarget?.fullName ?? ''} (${deleteEmpTarget?.employeeCode ?? ''})?`}
        confirmLabel="Delete"
        destructive
        isBusy={deleteEmpMutation.isPending}
        onConfirm={() => {
          if (deleteEmpTarget) deleteEmpMutation.mutate(deleteEmpTarget.id);
        }}
        onCancel={() => setDeleteEmpTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteShiftTarget)}
        title="Delete Shift"
        message={`Delete shift "${deleteShiftTarget?.name ?? ''}"?`}
        confirmLabel="Delete"
        destructive
        isBusy={deleteShiftMutation.isPending}
        onConfirm={() => {
          if (deleteShiftTarget) deleteShiftMutation.mutate(deleteShiftTarget.id);
        }}
        onCancel={() => setDeleteShiftTarget(null)}
      />
    </div>
  );
}
