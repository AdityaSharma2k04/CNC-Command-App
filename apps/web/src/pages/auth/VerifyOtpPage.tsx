import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { apiClient, ApiError } from '../../lib/apiClient';
import { TerminalPanel } from '../../components/TerminalPanel';
import { useToast } from '../../components/ToastProvider';

interface VerifyOtpState {
  email?: string;
  devOtpHint?: string;
}

export function VerifyOtpPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const state = (location.state as VerifyOtpState | null) ?? {};

  const [email, setEmail] = useState(state.email ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await apiClient.post(
        '/api/auth/verify-otp',
        { email: email.trim(), code: code.trim(), purpose: 'register' },
        { skipAuth: true },
      );
      notify('Account verified. You can now sign in.', 'success');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'OTP verification failed.',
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
              EMAIL VERIFICATION
            </div>
            <h1 className="text-xl font-bold uppercase tracking-[0.12em] text-white">
              Verify 6-Digit OTP
            </h1>
          </div>

          {state.devOtpHint && (
            <div className="mb-4 border border-[#FF6600]/40 bg-[#FF6600]/10 px-3 py-2 text-xs text-[#FF6600]">
              <div className="text-[10px] uppercase tracking-[0.18em]">
                DEV OTP HINT
              </div>
              <div className="mt-1 text-base font-bold tracking-[0.3em] text-white">
                {state.devOtpHint}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                6-Digit OTP Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                required
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-center text-lg tracking-[0.4em] text-white focus:border-[#FF6600] focus:outline-none"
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
              <ShieldCheck className="h-4 w-4" />
              {isSubmitting ? 'VERIFYING...' : 'VERIFY CODE'}
            </button>
          </form>

          <div className="mt-4 text-center text-[11px] text-[#A1A1A1]">
            <Link to="/login" className="text-[#FF6600] hover:underline">
              Return to Sign In
            </Link>
          </div>
        </TerminalPanel>
      </div>
    </div>
  );
}
