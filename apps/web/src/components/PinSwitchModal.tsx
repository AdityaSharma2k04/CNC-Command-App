import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, UserCheck, XCircle } from 'lucide-react';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type { RosterEmployee } from '../lib/types';
import { Modal } from './Modal';
import { useToast } from './ToastProvider';

interface PinSwitchModalProps {
  open: boolean;
  onClose: () => void;
}

export function PinSwitchModal({ open, onClose }: PinSwitchModalProps) {
  const { user, actingEmployee, can, switchActingEmployee, clearActingEmployee } =
    useAuth();
  const { notify } = useToast();
  const [employeeCode, setEmployeeCode] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const rosterQuery = useQuery({
    queryKey: ['attendance', 'roster'],
    queryFn: () => apiClient.get<RosterEmployee[]>('/api/attendance/roster'),
    enabled: open && can('operator_pin_access'),
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!employeeCode.trim() || !/^\d{4,6}$/.test(pin)) {
      setError('Select an employee and enter a 4-6 digit PIN.');
      return;
    }

    setIsSubmitting(true);
    try {
      const switched = await switchActingEmployee(employeeCode.trim(), pin);
      notify(
        `Switched acting operator to ${switched?.fullName ?? employeeCode}`,
        'success',
      );
      setPin('');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(
          `Locked out. Retry in ${err.retryAfterSeconds ?? 900}s.`,
        );
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Failed to verify operator PIN.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClear = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await clearActingEmployee();
      notify('Cleared acting operator override.', 'info');
      setPin('');
      setEmployeeCode('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear override.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Quick PIN Switch"
      subtitle="SHARED KIOSK // ACTING OPERATOR"
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      {actingEmployee && (
        <div className="mb-4 flex items-center justify-between border border-[#FF6600]/40 bg-[#FF6600]/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 text-[#FF6600]">
            <UserCheck className="h-4 w-4" />
            <span>
              ACTIVE: {actingEmployee.employeeCode} — {actingEmployee.fullName}
            </span>
          </div>
          {actingEmployee.id !== user?.employeeId && (
            <button
              type="button"
              onClick={handleClear}
              disabled={isSubmitting}
              className="flex items-center gap-1 border border-[#FF6600]/40 px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[#FF6600] hover:bg-[#FF6600]/20"
            >
              <XCircle className="h-3 w-3" />
              Revert
            </button>
          )}
        </div>
      )}

      {!can('operator_pin_access') ? (
        <p className="text-xs text-[#A1A1A1]">
          Your role does not have <code className="text-[#FF6600]">operator_pin_access</code>.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
              Operator
            </label>
            <select
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value)}
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
              required
            >
              <option value="">Select operator...</option>
              {(rosterQuery.data ?? []).map((emp) => (
                <option key={emp.id} value={emp.employeeCode}>
                  {emp.employeeCode} — {emp.fullName} ({emp.status.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
              PIN Code (4-6 digits)
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm tracking-[0.35em] text-white focus:border-[#FF6600] focus:outline-none"
              required
            />
          </div>

          {error && (
            <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] border border-[#333333] bg-[#292929] px-4 text-xs uppercase tracking-[0.14em] text-[#A1A1A1] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[44px] items-center gap-2 bg-[#FF6600] px-4 text-xs font-bold uppercase tracking-[0.14em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {isSubmitting ? 'VERIFYING...' : 'Switch Operator'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
