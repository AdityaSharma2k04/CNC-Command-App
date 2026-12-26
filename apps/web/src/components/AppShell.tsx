import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  CalendarClock,
  ChevronDown,
  Cpu,
  FileCode2,
  History,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_FACTORY_TIMEZONE,
  getLocalDateTimeParts,
  resolveActiveShift,
  type FeatureKey,
} from '@cnc/shared';
import { apiClient } from '../lib/apiClient';
import { useAuth } from '../lib/authContext';
import type { AlertsListResponse, DashboardResponse } from '../lib/types';
import { useLiveEvents } from '../lib/useLiveEvents';
import { PinSwitchModal } from './PinSwitchModal';
import { StatusPill } from './StatusPill';

interface NavItem {
  to: string;
  label: string;
  feature: FeatureKey;
  icon: LucideIcon;
  end?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'OPERATIONS',
    items: [
      { to: '/', label: 'Dashboard', feature: 'dashboard', icon: LayoutDashboard, end: true },
      { to: '/machines', label: 'Machine Management', feature: 'machine_monitor', icon: Cpu },
      { to: '/jobs', label: 'Job Management', feature: 'machine_monitor', icon: Wrench },
      { to: '/timeline', label: 'Timeline View', feature: 'kinetic_production_timeline', icon: Activity },
    ],
  },
  {
    title: 'TOOLING & RESOURCES',
    items: [
      { to: '/g-codes', label: 'G-Codes', feature: 'g_code', icon: FileCode2 },
      { to: '/inventory', label: 'Inventory', feature: 'inventory', icon: Boxes },
      { to: '/attendance', label: 'Attendance', feature: 'attendance', icon: Users },
      { to: '/gallery', label: 'Picture Gallery', feature: 'picture_gallery', icon: ImageIcon },
    ],
  },
  {
    title: 'ANALYTICS & LOGS',
    items: [
      { to: '/job-history', label: 'Job History', feature: 'job_history', icon: History },
      { to: '/production-log', label: 'Production Log', feature: 'production_log', icon: CalendarClock },
      { to: '/reports', label: 'Reports', feature: 'monthly_operational_report', icon: BarChart3 },
    ],
  },
];

const DEFAULT_SHIFT_WINDOWS = [
  { id: 'shift-a', name: 'Shift A', startTime: '06:00', endTime: '14:00', status: 'active' as const },
  { id: 'shift-b', name: 'Shift B', startTime: '14:00', endTime: '22:00', status: 'active' as const },
  { id: 'shift-night', name: 'Night Shift', startTime: '22:00', endTime: '06:00', status: 'active' as const },
];

export function AppShell() {
  const { user, actingEmployee, can, logout } = useAuth();
  const navigate = useNavigate();
  const sseState = useLiveEvents();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, []);

  const alertsQuery = useQuery({
    queryKey: ['alerts'],
    queryFn: () => apiClient.get<AlertsListResponse>('/api/messages/alerts'),
    enabled: can('notification_alerts'),
  });

  const dashboardShiftQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiClient.get<DashboardResponse>('/api/dashboard'),
    enabled: can('dashboard'),
    staleTime: 30_000,
  });

  const clockParts = getLocalDateTimeParts(now, DEFAULT_FACTORY_TIMEZONE);
  const timeString = `${String(clockParts.localHour).padStart(2, '0')}:${String(clockParts.localMinute).padStart(2, '0')}:${String(clockParts.localSecond).padStart(2, '0')}`;
  const fallbackShift = resolveActiveShift(
    now,
    DEFAULT_SHIFT_WINDOWS,
    DEFAULT_FACTORY_TIMEZONE,
  );
  const activeShiftName =
    dashboardShiftQuery.data?.activeShift?.name ??
    fallbackShift?.shift.name ??
    'OFF SHIFT';

  const sseColor =
    sseState === 'connected'
      ? 'bg-[#34D399]'
      : sseState === 'reconnecting'
        ? 'bg-[#FF6600]'
        : 'bg-[#F87171]';

  const unreadCount = alertsQuery.data?.unreadCount ?? 0;

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const renderNavLinks = (closeOnSelect: boolean) => (
    <nav className="flex flex-col gap-5 p-3">
      {NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter((item) => can(item.feature));
        if (visibleItems.length === 0) return null;
        return (
          <div key={group.title}>
            <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#A1A1A1]">
              {group.title}
            </div>
            <ul className="space-y-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={() => {
                        if (closeOnSelect) setSidebarOpen(false);
                      }}
                      className={({ isActive }) =>
                        `flex min-h-[44px] items-center gap-3 border px-3 text-xs tracking-wide transition-colors ${
                          isActive
                            ? 'border-[#FF6600]/30 bg-[#FF6600]/10 font-semibold text-[#FF6600]'
                            : 'border-transparent text-[#A1A1A1] hover:bg-[#292929] hover:text-white'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#151515] text-white">
      {/* Fixed 56px Top Header */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between border-b border-[#333333] bg-[#1C1C1C] px-3 md:px-4">
        {/* Left: Menu toggle + Brand + SSE dot */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="flex h-11 w-11 items-center justify-center border border-[#333333] bg-[#292929] text-white md:hidden"
          >
            {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-[0.2em] text-white sm:text-base">
              CNC <span className="text-[#FF6600]">COMMAND</span>
            </span>
            <span
              title={`Live events: ${sseState}`}
              aria-label={`Live events ${sseState}`}
              data-testid="sse-status-dot"
              className={`h-2.5 w-2.5 rounded-full ${sseColor}`}
            />
          </div>
        </div>

        {/* Center: Live IST clock + active shift pill */}
        <div className="hidden items-center gap-3 md:flex">
          <span className="text-xs tracking-[0.12em] text-[#A1A1A1]">
            {clockParts.localDate}
          </span>
          <span className="text-sm font-semibold tabular-nums text-white">
            {timeString} IST
          </span>
          <span className="border border-[#FF6600]/30 bg-[#FF6600]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#FF6600]">
            {activeShiftName}
          </span>
        </div>

        {/* Right: Quick PIN Switch, Bell, Settings, Profile menu */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {can('operator_pin_access') && (
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              aria-label="Quick PIN Switch"
              className="flex min-h-[40px] items-center gap-1.5 border border-[#333333] bg-[#292929] px-2.5 text-xs text-white hover:border-[#FF6600]"
            >
              <KeyRound className="h-4 w-4 text-[#FF6600]" />
              {actingEmployee && (
                <span className="hidden text-[10px] uppercase tracking-[0.14em] text-[#FF6600] lg:inline">
                  {actingEmployee.employeeCode}
                </span>
              )}
            </button>
          )}

          {can('notification_alerts') && (
            <button
              type="button"
              onClick={() => navigate('/messages')}
              aria-label="Notifications and alerts"
              className="relative flex h-10 w-10 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex min-h-[16px] min-w-[16px] items-center justify-center bg-[#FF6600] px-1 text-[9px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>
          )}

          {can('system_settings') && (
            <button
              type="button"
              onClick={() => navigate('/settings')}
              aria-label="System Settings"
              className="flex h-10 w-10 items-center justify-center border border-[#333333] bg-[#292929] text-white hover:border-[#FF6600]"
            >
              <Settings className="h-4 w-4" />
            </button>
          )}

          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              aria-expanded={profileOpen}
              className="flex min-h-[40px] items-center gap-2 border border-[#333333] bg-[#292929] px-2.5 text-left hover:border-[#FF6600]"
            >
              <div className="hidden max-w-[120px] truncate text-xs text-white sm:block">
                {user?.displayName ?? 'Operator'}
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-[#A1A1A1]" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-1 w-64 border border-[#333333] bg-[#1C1C1C] p-3 shadow-xl">
                <div className="border-b border-[#333333] pb-3">
                  <div className="text-xs font-bold text-white">
                    {user?.displayName}
                  </div>
                  <div className="truncate text-[11px] text-[#A1A1A1]">
                    {user?.email}
                  </div>
                  <div className="mt-2">
                    <StatusPill status={user?.role ?? 'operator'} />
                  </div>
                </div>
                {actingEmployee && (
                  <div className="border-b border-[#333333] py-2 text-[11px] text-[#A1A1A1]">
                    Acting Operator:{' '}
                    <span className="text-[#FF6600]">
                      {actingEmployee.employeeCode} ({actingEmployee.fullName})
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2 flex min-h-[40px] w-full items-center gap-2 border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 text-xs uppercase tracking-[0.14em] text-[#F87171] hover:bg-[#DC2626]/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Desktop Fixed 224px Sidebar */}
      <aside className="fixed top-14 bottom-0 left-0 z-30 hidden w-56 overflow-y-auto border-r border-[#333333] bg-[#1C1C1C] md:block">
        {renderNavLinks(false)}
      </aside>

      {/* Mobile Overlay Drawer (< 768px) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="absolute top-14 bottom-0 left-0 w-64 overflow-y-auto border-r border-[#333333] bg-[#1C1C1C]">
            {renderNavLinks(true)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="min-h-screen pt-14 md:pl-56">
        <div className="mx-auto max-w-[1600px] p-4 md:p-6">
          <Outlet />
        </div>
      </main>

      <PinSwitchModal
        open={pinModalOpen}
        onClose={() => setPinModalOpen(false)}
      />
    </div>
  );
}
