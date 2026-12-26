import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type {
  ActingEmployeeSummary,
  AuthTokensResponse,
  AuthUserDto,
  FeatureKey,
} from '@cnc/shared';
import {
  apiClient,
  broadcastLogout,
  broadcastTokens,
  onForcedLogout,
} from './apiClient';
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  hydrateStorage,
  saveAccessToken,
  saveTokens,
} from './storage';
import type { AuthMePayload } from './types';

interface AuthContextValue {
  user: AuthUserDto | null;
  actingEmployee: ActingEmployeeSummary | null;
  permissions: Partial<Record<FeatureKey, boolean>>;
  isLoading: boolean;
  isAuthenticated: boolean;
  can: (feature: FeatureKey) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  switchActingEmployee: (
    employeeCode: string,
    pin: string,
  ) => Promise<ActingEmployeeSummary | null>;
  clearActingEmployee: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [actingEmployee, setActingEmployee] =
    useState<ActingEmployeeSummary | null>(null);
  const [permissions, setPermissions] = useState<
    Partial<Record<FeatureKey, boolean>>
  >({});
  const [isLoading, setIsLoading] = useState(true);

  const resetAuthState = useCallback(() => {
    setUser(null);
    setActingEmployee(null);
    setPermissions({});
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await apiClient.get<AuthMePayload>('/api/auth/me');
    setUser(me.user);
    setActingEmployee(me.actingEmployee);
    setPermissions(me.permissions);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onForcedLogout(() => {
      if (active) {
        resetAuthState();
      }
    });

    void (async () => {
      await hydrateStorage();
      const token = getAccessToken();
      if (!token) {
        if (active) setIsLoading(false);
        return;
      }
      try {
        await refreshMe();
      } catch {
        await clearTokens();
        if (active) resetAuthState();
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshMe, resetAuthState]);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiClient.post<AuthTokensResponse>(
        '/api/auth/login',
        { email, password },
        { skipAuth: true },
      );
      await saveTokens(data.accessToken, data.refreshToken);
      broadcastTokens(data.accessToken, data.refreshToken);
      await refreshMe();
    },
    [refreshMe],
  );

  const logout = useCallback(async () => {
    const refreshToken = getRefreshToken();
    try {
      await apiClient.post('/api/auth/logout', {
        refreshToken: refreshToken ?? undefined,
      });
    } catch {
      // Clear local session regardless of network failure
    }
    await clearTokens();
    broadcastLogout();
    resetAuthState();
  }, [resetAuthState]);

  const switchActingEmployee = useCallback(
    async (employeeCode: string, pin: string) => {
      const res = await apiClient.post<{
        accessToken: string;
        actingEmployee: ActingEmployeeSummary | null;
      }>('/api/auth/acting-employee', { employeeCode, pin });
      await saveAccessToken(res.accessToken);
      const refresh = getRefreshToken();
      if (refresh) broadcastTokens(res.accessToken, refresh);
      setActingEmployee(res.actingEmployee);
      return res.actingEmployee;
    },
    [],
  );

  const clearActingEmployee = useCallback(async () => {
    const res = await apiClient.delete<{
      accessToken: string;
      actingEmployee: ActingEmployeeSummary | null;
    }>('/api/auth/acting-employee');
    await saveAccessToken(res.accessToken);
    const refresh = getRefreshToken();
    if (refresh) broadcastTokens(res.accessToken, refresh);
    setActingEmployee(res.actingEmployee);
  }, []);

  const can = useCallback(
    (feature: FeatureKey): boolean => {
      if (!user) return false;
      if (user.role === 'admin') return true;
      return permissions[feature] === true;
    },
    [user, permissions],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      actingEmployee,
      permissions,
      isLoading,
      isAuthenticated: user !== null,
      can,
      login,
      logout,
      refreshMe,
      switchActingEmployee,
      clearActingEmployee,
    }),
    [
      user,
      actingEmployee,
      permissions,
      isLoading,
      can,
      login,
      logout,
      refreshMe,
      switchActingEmployee,
      clearActingEmployee,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

export function ProtectedRoute({
  feature,
  children,
}: {
  feature?: FeatureKey;
  children: ReactNode;
}) {
  const { isLoading, isAuthenticated, can } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#151515] text-xs uppercase tracking-[0.2em] text-[#A1A1A1]">
        INITIALIZING TERMINAL SESSION...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (feature && !can(feature)) {
    return (
      <div className="p-6">
        <div className="border border-[#F87171]/40 bg-[#1C1C1C] p-6">
          <div className="text-[11px] uppercase tracking-[0.18em] text-[#F87171]">
            ACCESS DENIED // RBAC
          </div>
          <h2 className="mt-2 text-lg font-bold text-white">
            Insufficient Permission
          </h2>
          <p className="mt-1 text-sm text-[#A1A1A1]">
            Your role does not have permission for feature{' '}
            <code className="text-[#FF6600]">{feature}</code>.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
