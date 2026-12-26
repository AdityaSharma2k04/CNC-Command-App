import type { ReactNode } from 'react';
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/ToastProvider';
import { AuthProvider, ProtectedRoute } from './lib/authContext';
import { isNativeRuntime } from './lib/platform';
import { AttendancePage } from './pages/AttendancePage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { VerifyOtpPage } from './pages/auth/VerifyOtpPage';
import { DashboardPage } from './pages/DashboardPage';
import { GalleryPage } from './pages/GalleryPage';
import { GCodesPage } from './pages/GCodesPage';
import { InventoryPage } from './pages/InventoryPage';
import { JobHistoryPage } from './pages/JobHistoryPage';
import { JobsPage } from './pages/JobsPage';
import { MachinesPage } from './pages/MachinesPage';
import { MessagesPage } from './pages/MessagesPage';
import { ProductionLogPage } from './pages/ProductionLogPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { TimelinePage } from './pages/TimelinePage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
});

function PlatformRouter({ children }: { children: ReactNode }) {
  return isNativeRuntime() ? (
    <HashRouter>{children}</HashRouter>
  ) : (
    <BrowserRouter>{children}</BrowserRouter>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <PlatformRouter>
            <Routes>
              {/* Public Auth Screens */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-otp" element={<VerifyOtpPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />

              {/* Authenticated Shell */}
              <Route
                element={
                  <ProtectedRoute>
                    <AppShell />
                  </ProtectedRoute>
                }
              >
                <Route
                  path="/"
                  element={
                    <ProtectedRoute feature="dashboard">
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/machines"
                  element={
                    <ProtectedRoute feature="machine_monitor">
                      <MachinesPage />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/jobs"
                  element={
                    <ProtectedRoute feature="machine_monitor">
                      <JobsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/timeline"
                  element={
                    <ProtectedRoute feature="kinetic_production_timeline">
                      <TimelinePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/g-codes"
                  element={
                    <ProtectedRoute feature="g_code">
                      <GCodesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/inventory"
                  element={
                    <ProtectedRoute feature="inventory">
                      <InventoryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/attendance"
                  element={
                    <ProtectedRoute feature="attendance">
                      <AttendancePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/gallery"
                  element={
                    <ProtectedRoute feature="picture_gallery">
                      <GalleryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/job-history"
                  element={
                    <ProtectedRoute feature="job_history">
                      <JobHistoryPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/production-log"
                  element={
                    <ProtectedRoute feature="production_log">
                      <ProductionLogPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute feature="monthly_operational_report">
                      <ReportsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/messages"
                  element={
                    <ProtectedRoute feature="notification_alerts">
                      <MessagesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute feature="system_settings">
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </PlatformRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
