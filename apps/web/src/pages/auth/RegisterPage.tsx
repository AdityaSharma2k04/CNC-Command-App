import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { apiClient, ApiError } from '../../lib/apiClient';
import { TerminalPanel } from '../../components/TerminalPanel';
import { ServerUrlDrawer } from './ServerUrlDrawer';

export function RegisterPage() {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [certification, setCertification] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await apiClient.post<{
        ok: boolean;
        email: string;
        devOtpHint?: string;
      }>(
        '/api/auth/register',
        {
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          ...(shiftId.trim() ? { shiftId: shiftId.trim() } : {}),
          ...(certification.trim() ? { certification: certification.trim() } : {}),
          ...(pin.trim() ? { pin: pin.trim() } : {}),
        },
        { skipAuth: true },
      );

      navigate('/verify-otp', {
        state: {
          email: res.email,
          purpose: 'register',
          devOtpHint: res.devOtpHint,
        },
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Registration failed. Check server connection.',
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
              NEW ACCOUNT // OTP REQUIRED
            </div>
            <h1 className="text-xl font-bold uppercase tracking-[0.12em] text-white">
              Register Operator
            </h1>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                Full Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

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
                Password (min 8 chars)
              </label>
              <input
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Shift ID (Optional)
                </label>
                <input
                  type="text"
                  value={shiftId}
                  onChange={(e) => setShiftId(e.target.value)}
                  placeholder="Optional"
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                  Kiosk PIN (Optional)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="4-6 digits"
                  className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white focus:border-[#FF6600] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                Safety Certification (Optional)
              </label>
              <input
                type="text"
                value={certification}
                onChange={(e) => setCertification(e.target.value)}
                placeholder="e.g. Certified 5-Axis"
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
              <UserPlus className="h-4 w-4" />
              {isSubmitting ? 'CREATING...' : 'CREATE ACCOUNT'}
            </button>
          </form>

          <div className="mt-4 text-center text-[11px] text-[#A1A1A1]">
            Already registered?{' '}
            <Link to="/login" className="text-[#FF6600] hover:underline">
              Back to Sign In
            </Link>
          </div>

          <ServerUrlDrawer />
        </TerminalPanel>
      </div>
    </div>
  );
}
