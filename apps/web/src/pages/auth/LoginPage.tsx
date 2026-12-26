import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LogIn, Terminal } from 'lucide-react';
import { ApiError } from '../../lib/apiClient';
import { useAuth } from '../../lib/authContext';
import { TerminalPanel } from '../../components/TerminalPanel';
import { ServerUrlDrawer } from './ServerUrlDrawer';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@cnccommand.local', password: 'Password@123' },
  { label: 'Lead', email: 'lead@cnccommand.local', password: 'Password@123' },
  { label: 'Operator', email: 'operator@cnccommand.local', password: 'Password@123' },
] as const;

export function LoginPage() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const from =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ??
    '/';

  if (isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  const submitLogin = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    setIsSubmitting(true);
    try {
      await login(targetEmail.trim(), targetPassword);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(
          `Too many failed attempts. Retry in ${err.retryAfterSeconds ?? 900}s.`,
        );
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach CNC Command API server.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitLogin(email, password);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#151515] p-4">
      <div className="w-full max-w-md">
        <TerminalPanel brackets className="p-6">
          <div className="mb-6 flex items-center gap-3 border-b border-[#333333] pb-4">
            <div className="flex h-10 w-10 items-center justify-center border border-[#FF6600]/40 bg-[#FF6600]/10">
              <Terminal className="h-5 w-5 text-[#FF6600]" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#FF6600]">
                WORKSHOP TERMINAL
              </div>
              <h1 className="text-xl font-bold tracking-[0.14em] text-white">
                CNC COMMAND
              </h1>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]"
              >
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@cnccommand.local"
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white placeholder-[#A1A1A1]/50 focus:border-[#FF6600] focus:outline-none"
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full border border-[#333333] bg-[#292929] px-3 text-sm text-white placeholder-[#A1A1A1]/50 focus:border-[#FF6600] focus:outline-none"
                required
              />
            </div>

            {error && (
              <div
                role="alert"
                className="border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#F87171]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#FF6600] text-xs font-bold uppercase tracking-[0.18em] text-white hover:bg-[#FF6600]/90 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {isSubmitting ? 'AUTHENTICATING...' : 'SIGN IN'}
            </button>
          </form>

          <div className="mt-4 flex items-center justify-between text-[11px] text-[#A1A1A1]">
            <Link to="/register" className="hover:text-[#FF6600]">
              Create Operator Account
            </Link>
            <Link to="/forgot-password" className="hover:text-[#FF6600]">
              Forgot Password?
            </Link>
          </div>

          {import.meta.env.DEV && (
            <div className="mt-5 border-t border-[#333333] pt-4">
              <div className="mb-2 text-[10px] uppercase tracking-[0.18em] text-[#A1A1A1]">
                Quick Demo Accounts (DEV ONLY)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {DEMO_ACCOUNTS.map((acct) => (
                  <button
                    key={acct.label}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setEmail(acct.email);
                      setPassword(acct.password);
                      void submitLogin(acct.email, acct.password);
                    }}
                    className="min-h-[38px] border border-[#333333] bg-[#292929] text-[10px] font-semibold uppercase tracking-[0.14em] text-white hover:border-[#FF6600] hover:text-[#FF6600] disabled:opacity-50"
                  >
                    {acct.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <ServerUrlDrawer />
        </TerminalPanel>
      </div>
    </div>
  );
}
