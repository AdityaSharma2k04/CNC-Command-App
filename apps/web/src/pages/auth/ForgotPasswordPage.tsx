import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Mail } from 'lucide-react';
import { apiClient, ApiError } from '../../lib/apiClient';
import { TerminalPanel } from '../../components/TerminalPanel';
import { useToast } from '../../components/ToastProvider';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestOtp = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await apiClient.post<{ ok: boolean; devOtpHint?: string }>(
        '/api/auth/forgot-password',
        { email: email.trim() },
        { skipAuth: true },
      );
      setDevOtpHint(res.devOtpHint);
      setStep('reset');
      notify('If an account exists, a reset OTP was sent.', 'info');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to send reset code.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await apiClient.post(
        '/api/auth/reset-password',
        { email: email.trim(), code: code.trim(), newPassword },
        { skipAuth: true },
      );
      notify('Password updated. Please sign in.', 'success');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Password reset failed.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#151515] p-4">
      <div className="w-full max-w-md">
        <TerminalPanel brackets className="p-6">
          <div className="mb-5 border-b border-[#333333] pb-3">
            <div className="text-[10px] uppercase tracking-[0.2em] text-[#FF6600]">
              CREDENTIAL RECOVERY
            </div>
            <h1 className="text-xl font-bold uppercase tracking-[0.12em] text-white">
              Reset Password
            </h1>
          </div>

          {devOtpHint && (
            <div className="mb-4 border border-[#FF6600]/40 bg-[#FF6600]/10 px-3 py-2 text-xs text-[#FF6600]">
              <div className="text-[10px] uppercase tracking-[0.18em]">
                DEV OTP HINT
              </div>
              <div className="mt-1 text-base font-bold tracking-[0.3em] text-white">
                {devOtpHint}
              </div>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Account Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              {error && (
                <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#FF6600] text-xs font-bold uppercase tracking-[0.18em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
              >
                <Mail className="h-4 w-4" />
                {isSubmitting ? 'SENDING...' : 'SEND RESET OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  6-Digit OTP
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-center text-lg tracking-[0.4em] text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  New Password (min 8 chars)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>

              {error && (
                <div className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#FF6600] text-xs font-bold uppercase tracking-[0.18em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {isSubmitting ? 'UPDATING...' : 'UPDATE PASSWORD'}
              </button>
            </form>
          )}

          <div className="mt-4 text-center text-[11px] text-[#A1A1A1]">
            <Link to="/login" className="text-[#FF6600] hover:underline">
              Back to Sign In
            </Link>
          </div>
        </TerminalPanel>
      </div>
    </div>
  );
}
