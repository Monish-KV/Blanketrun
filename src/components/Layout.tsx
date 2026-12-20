import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  RotateCcw,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { NavSection, UserRole } from '../types/domain';
import { formatDateTime, ROLE_LABELS } from '../utils/formatters';
import { ConfirmDialog } from './ui/ConfirmDialog';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'shelters', label: 'Shelters', icon: Building2 },
  { id: 'donations', label: 'Donations', icon: Package },
  { id: 'warmth_gap', label: 'Warmth Gap Analysis', icon: Activity },
  { id: 'allocation', label: 'Intelligent Allocation', icon: GitBranch },
  { id: 'volunteers', label: 'Volunteer Coordination', icon: Truck },
];

const PAGE_TITLES: Record<NavSection, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Operational overview across shelters, supply inventory, and deliveries.',
  },
  shelters: {
    title: 'Shelters',
    subtitle: 'Manage shelter capacity, usable winter supplies, requests, and shortages.',
  },
  donations: {
    title: 'Donations',
    subtitle: 'Register incoming supplies and track available quantities for allocation.',
  },
  warmth_gap: {
    title: 'Warmth Gap Analysis',
    subtitle: 'Transparent 0–100 priority scoring using shelter needs and simulated weather.',
  },
  allocation: {
    title: 'Intelligent Allocation',
    subtitle: 'Priority-based matching recommendations within available donation stock.',
  },
  volunteers: {
    title: 'Volunteer Coordination',
    subtitle: 'Claim available pickups, assign volunteers, and track delivery status.',
  },
};

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    state,
    connectionMode,
    authUser,
    cloudError,
    isSyncing,
    refreshCloudData,
    signOut,
    activeSection,
    setActiveSection,
    setRole,
    metrics,
    markNotificationRead,
    markAllNotificationsRead,
    resetDemoData,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    if (notifOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifOpen]);

  const currentPage = PAGE_TITLES[activeSection];
  const isDemo = connectionMode === 'demo';

  const handleNavClick = (section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#101C2C] flex">
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 lg:left-0 bg-white border-r border-[#E2E8F0] z-30">
        <div className="h-14 flex items-center px-5 border-b border-[#E2E8F0] shrink-0">
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="text-left group focus-visible:outline-none"
          >
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded bg-[#2563EB] flex items-center justify-center shrink-0">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 5.5H13.5M2.5 8.5H10.5M2.5 11.5H8"
                    stroke="#FFFFFF"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="text-[15px] font-semibold tracking-tight text-[#101C2C] whitespace-nowrap">
                BlanketRun
              </span>
            </div>
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'text-[#526071] hover:bg-[#F5F7FA] hover:text-[#101C2C]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#2563EB]' : 'text-[#64748B]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-[#E2E8F0] space-y-2 shrink-0">
          <div className="px-3 py-1.5">
            {isDemo ? (
              <>
                <p className="text-xs font-medium text-[#92400E]">Demo mode · Local storage</p>
                <p className="mt-0.5 text-xs text-[#64748B] leading-snug">
                  Not connected to AWS. Changes stay in this browser.
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-medium text-[#15803D]">AWS Cognito session</p>
                <p className="mt-0.5 text-xs text-[#64748B] leading-snug truncate" title={authUser?.email}>
                  {authUser?.email}
                </p>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  Role: {ROLE_LABELS[state.activeRole]}
                </p>
              </>
            )}
          </div>
          {isDemo && (
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#526071] bg-white border border-[#E2E8F0] rounded-md hover:text-[#101C2C] hover:bg-[#F5F7FA] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              Reset demo data
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void signOut();
            }}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#526071] bg-white border border-[#E2E8F0] rounded-md hover:text-[#101C2C] hover:bg-[#F5F7FA] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {isDemo ? 'Exit demo mode' : 'Sign out'}
          </button>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#101C2C]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-white border-r border-[#E2E8F0] flex flex-col h-full">
            <div className="h-14 flex items-center justify-between px-4 border-b border-[#E2E8F0]">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded bg-[#2563EB] flex items-center justify-center shrink-0">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M2.5 5.5H13.5M2.5 8.5H10.5M2.5 11.5H8"
                      stroke="#FFFFFF"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <span className="text-[15px] font-semibold tracking-tight text-[#101C2C]">
                  BlanketRun
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-[#526071] hover:text-[#101C2C] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors text-left ${
                      active
                        ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'text-[#526071] hover:bg-[#F5F7FA] hover:text-[#101C2C]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#2563EB]' : 'text-[#64748B]'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E2E8F0] space-y-2">
              {isDemo && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setResetConfirmOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#526071] bg-white border border-[#E2E8F0] rounded-md hover:text-[#101C2C] hover:bg-[#F5F7FA] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset demo data
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signOut();
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#526071] bg-white border border-[#E2E8F0] rounded-md hover:text-[#101C2C] hover:bg-[#F5F7FA] transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                {isDemo ? 'Exit demo mode' : 'Sign out'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Compact top bar */}
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 text-[#526071] hover:text-[#101C2C] hover:bg-[#F5F7FA] rounded-md shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] sm:text-base font-semibold text-[#101C2C] truncate">
              {currentPage.title}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {isDemo ? (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="demo-role-select"
                  className="hidden sm:inline text-xs font-medium text-[#526071] whitespace-nowrap"
                >
                  Demo role
                </label>
                <select
                  id="demo-role-select"
                  value={state.activeRole}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="h-8 px-2.5 text-xs font-medium text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md hover:border-[#94A3B8] transition-colors cursor-pointer"
                >
                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-[#526071] whitespace-nowrap">
                  {authUser?.fullName} · <span className="font-medium text-[#101C2C]">{ROLE_LABELS[state.activeRole]}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void refreshCloudData();
                  }}
                  disabled={isSyncing}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-[#526071] bg-white border border-[#E2E8F0] rounded-md hover:text-[#101C2C] hover:bg-[#F5F7FA] disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            )}

            {/* Notifications popover */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                className="relative h-8 w-8 flex items-center justify-center text-[#526071] hover:text-[#101C2C] hover:bg-[#F5F7FA] border border-[#E2E8F0] rounded-md transition-colors shrink-0"
              >
                <Bell className="w-4 h-4" />
                {metrics.unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-[#DC2626] text-white text-[10px] font-semibold tabular-nums">
                    {metrics.unreadNotificationsCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white border border-[#CBD5E1] rounded-lg shadow-sm z-40">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E2E8F0]">
                    <span className="text-xs font-semibold text-[#101C2C]">Notifications</span>
                    {metrics.unreadNotificationsCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-xs font-medium text-[#2563EB] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8F0]">
                    {state.notifications.length === 0 ? (
                      <p className="px-4 py-6 text-xs text-[#64748B] text-center">
                        No notifications right now.
                      </p>
                    ) : (
                      state.notifications.slice(0, 8).map((notif) => (
                        <button
                          key={notif.id}
                          type="button"
                          onClick={() => {
                            markNotificationRead(notif.id);
                            if (notif.targetSection) {
                              setActiveSection(notif.targetSection);
                            }
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[#F5F7FA] transition-colors ${
                            notif.read ? 'bg-white' : 'bg-[#F8FAFC]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-[#101C2C] leading-snug">
                              {notif.title}
                            </p>
                            {!notif.read && (
                              <span
                                className="w-2 h-2 rounded-full bg-[#2563EB] shrink-0 mt-1"
                                aria-label="Unread"
                              />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#526071] leading-snug">
                            {notif.description}
                          </p>
                          <p className="mt-1 text-[11px] text-[#64748B] font-mono tabular-nums">
                            {formatDateTime(notif.timestamp)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page body */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 py-5 sm:py-6">
          {cloudError && !isDemo && (
            <div className="mb-4 px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs text-[#B91C1C]">
                <p className="font-semibold">Unable to sync with AWS AppSync</p>
                <p className="mt-0.5">{cloudError}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void refreshCloudData();
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-white border border-[#FCA5A5] rounded-md hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
              >
                Retry sync
              </button>
            </div>
          )}

          <div className="mb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <p className="text-sm text-[#526071]">{currentPage.subtitle}</p>
            <p className="text-xs text-[#64748B] whitespace-nowrap">
              Viewing as{' '}
              <span className="font-medium text-[#101C2C]">{ROLE_LABELS[state.activeRole]}</span>
              {isDemo ? ' (Demo Mode)' : ''}
            </p>
          </div>
          {children}
        </main>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          resetDemoData();
          setResetConfirmOpen(false);
        }}
        title="Reset demo data?"
        description="This replaces all shelters, donations, approved allocations, and volunteer task changes stored in your browser with the initial Indian sample dataset."
        confirmLabel="Reset data"
        destructive
      />
    </div>
  );
}
