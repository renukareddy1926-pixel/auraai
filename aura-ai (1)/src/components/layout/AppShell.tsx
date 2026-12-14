import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronRight,
  Clock,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useViewport } from '../../hooks/useViewport';
import { apiFetch } from '../../lib/api';
import { BottomSheet, BrandMark } from '../ui/Components';

interface NotificationItem {
  id: string;
  reminder_id: string | null;
  title: string;
  message: string;
  type: string;
  is_read: number;
  created_at: string;
}

const navItems = [
  { to: '/dashboard', label: 'Dashboard', mobileLabel: 'Home', icon: LayoutDashboard },
  { to: '/chat', label: 'Chat with AURA', mobileLabel: 'AURA', icon: MessageSquare },
  { to: '/tasks', label: 'Tasks', mobileLabel: 'Tasks', icon: CheckSquare },
  { to: '/reminders', label: 'Reminders', mobileLabel: 'Reminders', icon: Bell },
  { to: '/calendar', label: 'Calendar', mobileLabel: 'Calendar', icon: CalendarDays },
  { to: '/notes', label: 'Notes', mobileLabel: 'Notes', icon: FileText },
  { to: '/integrations', label: 'Integrations', mobileLabel: 'Integrations', icon: Plug },
  { to: '/settings', label: 'Settings', mobileLabel: 'Settings', icon: Settings },
];

const mobileBottomTabs = [
  { to: '/dashboard', label: 'Home', icon: Home },
  { to: '/chat', label: 'AURA', icon: MessageSquare },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
];

const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/chat': 'AURA Assistant',
  '/tasks': 'Tasks',
  '/reminders': 'Reminders',
  '/calendar': 'Calendar',
  '/notes': 'Notes',
  '/integrations': 'Integrations',
  '/settings': 'Settings',
};

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || 'U';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, resolvedTheme, applyTheme, logout } = useAuth();
  const { isMobile, isKeyboardOpen } = useViewport();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [tabletRailExpanded, setTabletRailExpanded] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dismissedBannerIds, setDismissedBannerIds] = useState<string[]>([]);
  const [bannerFeedback, setBannerFeedback] = useState<string | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const isChatRoute = location.pathname.startsWith('/chat');
  const initials = getInitials(user?.fullName);

  const pageTitle = useMemo(() => {
    const match = Object.entries(PAGE_TITLES).find(([prefix]) =>
      location.pathname.startsWith(prefix)
    );
    return match ? match[1] : 'AURA AI';
  }, [location.pathname]);

  const isMoreRouteActive =
    location.pathname.startsWith('/reminders') ||
    location.pathname.startsWith('/notes') ||
    location.pathname.startsWith('/integrations') ||
    location.pathname.startsWith('/settings');

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications'),
    refetchInterval: 15000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteNotificationMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const snoozeBannerMutation = useMutation({
    mutationFn: async (notif: NotificationItem) => {
      const snoozeAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      if (notif.reminder_id) {
        await apiFetch(`/api/reminders/${notif.reminder_id}`, {
          method: 'PATCH',
          body: JSON.stringify({ remindAt: snoozeAt }),
        });
      }
      await apiFetch(`/api/notifications/${notif.id}/read`, { method: 'POST' });
    },
    onSuccess: (_res, notif) => {
      setDismissedBannerIds((prev) => [...prev, notif.id]);
      setBannerFeedback('Reminder snoozed for 15 minutes');
      setTimeout(() => setBannerFeedback(null), 2600);
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const completeBannerMutation = useMutation({
    mutationFn: async (notif: NotificationItem) => {
      await apiFetch(`/api/notifications/${notif.id}/read`, { method: 'POST' });
    },
    onSuccess: (_res, notif) => {
      setDismissedBannerIds((prev) => [...prev, notif.id]);
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['reminders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  // Close desktop/tablet notification dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (!isMobile && notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isMobile]);

  // Close transient drawers/sheets on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
    setMoreSheetOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const unreadCount = notifData?.unreadCount ?? 0;
  const notifications = notifData?.notifications ?? [];

  // Active slide-down due reminder alerts (unread reminder notifications not dismissed in current UI session)
  const dueReminderBanners = useMemo(
    () =>
      notifications
        .filter(
          (n) =>
            n.type === 'reminder' &&
            n.is_read === 0 &&
            !dismissedBannerIds.includes(n.id)
        )
        .slice(0, 2),
    [notifications, dismissedBannerIds]
  );

  function renderNotificationList() {
    return (
      <>
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No notifications yet. Scheduled reminders and automation updates appear here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`px-4 py-3.5 flex items-start justify-between gap-3 ${
                  n.is_read === 0 ? 'bg-indigo-50/45 dark:bg-indigo-950/25' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    {n.is_read === 0 && (
                      <span
                        className="h-2 w-2 rounded-full bg-indigo-600 dark:bg-indigo-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {n.title}
                    </p>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {n.message}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {n.is_read === 0 && (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(n.id)}
                      aria-label="Mark notification as read"
                      className="h-9 px-2.5 inline-flex items-center gap-1 rounded-lg text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Read</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteNotificationMutation.mutate(n.id)}
                    aria-label="Delete notification"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-dvh flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-clip">
      {/* DESKTOP SIDEBAR (1200px+) */}
      <aside className="hidden desktop:flex desktop:w-64 desktop:flex-col desktop:fixed desktop:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 z-30">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-slate-800 shrink-0">
          <BrandMark />
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
          <Link
            to="/settings/profile"
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
          >
            <span className="h-8 w-8 rounded-full bg-indigo-600 dark:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                {user?.fullName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user?.email}</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {/* TABLET COLLAPSIBLE NAVIGATION RAIL (768px - 1199px) */}
      <aside
        className={`hidden md:flex desktop:hidden md:flex-col md:fixed md:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 z-30 transition-[width] duration-200 ${
          tabletRailExpanded ? 'w-56' : 'w-[74px]'
        }`}
      >
        <div className="h-16 px-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className={tabletRailExpanded ? 'px-1' : 'mx-auto'}>
            <BrandMark compact={!tabletRailExpanded} />
          </div>
          {tabletRailExpanded && (
            <button
              type="button"
              onClick={() => setTabletRailExpanded(false)}
              aria-label="Collapse tablet sidebar"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {!tabletRailExpanded && (
          <div className="px-2 pt-3 pb-1 flex justify-center">
            <button
              type="button"
              onClick={() => setTabletRailExpanded(true)}
              aria-label="Expand tablet sidebar"
              title="Expand sidebar"
              className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        )}

        <nav className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto" aria-label="Tablet navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={!tabletRailExpanded ? item.label : undefined}
                aria-label={item.label}
                className={({ isActive }) =>
                  `flex items-center ${
                    tabletRailExpanded ? 'gap-3 px-3' : 'justify-center px-0'
                  } min-h-[44px] rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {tabletRailExpanded && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5 shrink-0">
          <Link
            to="/settings/profile"
            title={user?.fullName || 'Profile'}
            className={`flex items-center ${
              tabletRailExpanded ? 'gap-2.5 px-2.5' : 'justify-center'
            } min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors`}
          >
            <span className="h-8 w-8 rounded-full bg-indigo-600 dark:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </span>
            {tabletRailExpanded && (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {user?.fullName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Profile</p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title="Log out"
            aria-label="Log out"
            className={`w-full flex items-center ${
              tabletRailExpanded ? 'gap-2.5 px-3' : 'justify-center'
            } min-h-[44px] rounded-xl text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {tabletRailExpanded && <span>Log out</span>}
          </button>
        </div>
      </aside>

      {/* OPTIONAL MOBILE SLIDE-OUT DRAWER (<768px) */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs animate-aura-fade-in"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 z-10 pt-safe pb-safe">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation drawer"
                className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm font-medium ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`
                    }
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-2.5 px-3 py-2">
                <span className="h-8 w-8 rounded-full bg-indigo-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {user?.fullName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {user?.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3.5 min-h-[44px] rounded-xl text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Log out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* MAIN CONTENT SHELL */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 desktop:pl-64 ${
          tabletRailExpanded ? 'md:pl-56' : 'md:pl-[74px]'
        }`}
      >
        {/* TOP BAR (Compact on Mobile, Spacious on Tablet/Desktop) */}
        <header className="sticky top-0 z-20 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white/92 dark:bg-slate-900/92 backdrop-blur-md">
          <div className="h-14 md:h-16 px-3 sm:px-6 desktop:px-8 flex items-center justify-between gap-2">
            {/* Left: Mobile Drawer Trigger + Compact Brand/Title */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden h-10 w-10 -ml-1 inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="md:hidden flex items-center gap-2 min-w-0">
                <BrandMark compact />
                <div className="min-w-0">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white truncate block leading-tight">
                    AURA AI
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate block leading-tight">
                    {pageTitle}
                  </span>
                </div>
              </div>
              <div className="hidden md:block min-w-0">
                <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                  {pageTitle}
                </h1>
              </div>
            </div>

            {/* Right: Theme toggle, Notifications bell, Compact Avatar */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => applyTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>

              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  className="relative h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {/* Tablet/Desktop Notification Popover */}
                {notifOpen && !isMobile && (
                  <div className="hidden md:block absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl z-40 overflow-hidden animate-aura-slide-down">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllReadMutation.mutate()}
                          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-96 overflow-y-auto">{renderNotificationList()}</div>
                  </div>
                )}
              </div>

              <Link
                to="/settings/profile"
                aria-label="Open profile settings"
                className="md:hidden h-10 w-10 inline-flex items-center justify-center"
              >
                <span className="h-8 w-8 rounded-full bg-indigo-600 dark:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center shadow-xs">
                  {initials}
                </span>
              </Link>
            </div>
          </div>
        </header>

        {/* SLIDE-DOWN DUE REMINDER NOTIFICATION BANNER STACK */}
        {(dueReminderBanners.length > 0 || bannerFeedback) && (
          <div
            aria-live="polite"
            className="fixed inset-x-0 top-[calc(3.75rem+env(safe-area-inset-top))] md:top-[calc(4.25rem+env(safe-area-inset-top))] desktop:left-64 md:left-[74px] z-35 px-3 sm:px-6 pointer-events-none flex flex-col items-center gap-2"
          >
            {bannerFeedback && (
              <div className="pointer-events-auto max-w-md w-full rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/95 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 shadow-lg text-center animate-aura-slide-down">
                {bannerFeedback}
              </div>
            )}

            {dueReminderBanners.map((banner) => (
              <div
                key={banner.id}
                className="pointer-events-auto max-w-lg w-full rounded-2xl border border-indigo-200 dark:border-indigo-700/70 bg-white/98 dark:bg-slate-900/98 backdrop-blur-md shadow-xl p-3.5 sm:p-4 animate-aura-slide-down"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                      <Clock className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                        Reminder due ·{' '}
                        {new Date(banner.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {banner.title}
                      </p>
                      {banner.message && banner.message !== banner.title && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                          {banner.message}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDismissedBannerIds((prev) => [...prev, banner.id])}
                    aria-label="Dismiss alert"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={snoozeBannerMutation.isPending}
                    onClick={() => snoozeBannerMutation.mutate(banner)}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Snooze 15m
                  </button>
                  <button
                    type="button"
                    disabled={completeBannerMutation.isPending}
                    onClick={() => completeBannerMutation.mutate(banner)}
                    className="min-h-[38px] px-3.5 rounded-lg bg-indigo-600 dark:bg-indigo-500 text-xs font-medium text-white hover:bg-indigo-700 dark:hover:bg-indigo-600 cursor-pointer"
                  >
                    Mark as done
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* MAIN CONTENT AREA */}
        <main
          className={`flex-1 min-w-0 ${
            isChatRoute
              ? 'p-0 md:p-6 desktop:px-8 desktop:py-6'
              : 'px-4 py-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 md:pb-8 desktop:px-8 desktop:py-7'
          }`}
        >
          <div className={isChatRoute ? 'h-full md:max-w-7xl md:mx-auto' : 'max-w-7xl mx-auto'}>
            {children}
          </div>
        </main>
      </div>

      {/* MOBILE BOTTOM NAVIGATION BAR (<768px, hidden while virtual keyboard is open) */}
      {!isKeyboardOpen && (
        <nav
          aria-label="Mobile bottom navigation"
          className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-safe"
        >
          <div className="grid grid-cols-5 h-15">
            {mobileBottomTabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] text-[11px] font-medium transition-colors ${
                      isActive
                        ? 'text-indigo-600 dark:text-indigo-400'
                        : 'text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        aria-hidden="true"
                        className={`absolute top-0 h-0.5 w-8 rounded-b-full transition-opacity duration-200 ${
                          isActive ? 'bg-indigo-600 dark:bg-indigo-400 opacity-100' : 'opacity-0'
                        }`}
                      />
                      <Icon
                        className={`h-5 w-5 transition-transform duration-200 ${
                          isActive ? 'scale-110' : 'scale-100'
                        }`}
                      />
                      <span>{tab.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreSheetOpen(true)}
              aria-label="More navigation options"
              aria-expanded={moreSheetOpen}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] text-[11px] font-medium transition-colors cursor-pointer ${
                isMoreRouteActive || moreSheetOpen
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-0.5 w-8 rounded-b-full transition-opacity duration-200 ${
                  isMoreRouteActive || moreSheetOpen
                    ? 'bg-indigo-600 dark:bg-indigo-400 opacity-100'
                    : 'opacity-0'
                }`}
              />
              <MoreHorizontal
                className={`h-5 w-5 transition-transform duration-200 ${
                  moreSheetOpen ? 'scale-110' : 'scale-100'
                }`}
              />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}

      {/* MOBILE MORE MENU BOTTOM SHEET */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="More"
        subtitle={user?.fullName ? `Signed in as ${user.fullName}` : undefined}
      >
        <div className="p-3 space-y-1">
          {[
            { to: '/reminders', label: 'Reminders', desc: 'Scheduled & recurring alerts', icon: Bell },
            { to: '/notes', label: 'Notes', desc: 'Folders & personal knowledge', icon: FileText },
            { to: '/integrations', label: 'Integrations', desc: 'Connected services & rules', icon: Plug },
            { to: '/settings', label: 'Settings', desc: 'Theme, AURA tone & security', icon: Settings },
            { to: '/settings/profile', label: 'Profile', desc: 'Name, timezone & preferences', icon: User },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  navigate(item.to);
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 active:bg-slate-100 dark:active:bg-slate-800 text-left cursor-pointer min-h-[52px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-9 w-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{item.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setMoreSheetOpen(false);
              setNotifOpen(true);
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 active:bg-slate-100 dark:active:bg-slate-800 text-left cursor-pointer min-h-[52px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-lg bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <Bell className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white">Notifications</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
          </button>

          <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                handleLogout();
              }}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer min-h-[48px] text-sm font-medium"
            >
              <LogOut className="h-4.5 w-4.5 shrink-0" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* MOBILE NOTIFICATION CENTER SHEET */}
      <BottomSheet
        open={notifOpen && isMobile}
        onClose={() => setNotifOpen(false)}
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        headerAction={
          unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => markAllReadMutation.mutate()}
              className="min-h-[36px] px-2.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 rounded-lg cursor-pointer"
            >
              Mark all read
            </button>
          ) : undefined
        }
      >
        {renderNotificationList()}
      </BottomSheet>
    </div>
  );
}
