import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bell, CheckCircle2, LogOut, Shield, Trash2, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { Button, Input } from '../components/ui/Components';

interface SessionInfo {
  id: string;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  last_used_at: string;
  isCurrent: boolean;
}

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Include at least one uppercase letter')
      .regex(/[a-z]/, 'Include at least one lowercase letter')
      .regex(/[0-9]/, 'Include at least one number')
      .regex(/[^A-Za-z0-9]/, 'Include at least one special character'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
];

function TouchSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full min-h-[52px] flex items-center justify-between gap-4 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 text-left cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/40 transition-colors"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900 dark:text-white">{label}</p>
        {description && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-indigo-600 dark:bg-indigo-500' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

export function SettingsPage() {
  const { user, preferences, refreshMe, applyTheme, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const section = location.pathname.includes('/security')
    ? 'security'
    : location.pathname.includes('/notifications')
      ? 'notifications'
      : 'profile';

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [timezone, setTimezone] = useState(user?.timezone || 'UTC');
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(preferences?.theme || 'system');
  const [aiTone, setAiTone] = useState<'concise' | 'balanced' | 'detailed'>(
    preferences?.ai_tone || 'balanced'
  );
  const [aiMemoryEnabled, setAiMemoryEnabled] = useState(
    preferences ? preferences.ai_memory_enabled === 1 : true
  );
  const [emailNotifications, setEmailNotifications] = useState(
    preferences ? preferences.email_notifications === 1 : true
  );
  const [reminderNotifications, setReminderNotifications] = useState(
    preferences ? preferences.reminder_notifications === 1 : true
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [passwordStatus, setPasswordStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setTimezone(user.timezone);
    }
    if (preferences) {
      setTheme(preferences.theme);
      setAiTone(preferences.ai_tone);
      setAiMemoryEnabled(preferences.ai_memory_enabled === 1);
      setEmailNotifications(preferences.email_notifications === 1);
      setReminderNotifications(preferences.reminder_notifications === 1);
    }
  }, [user, preferences]);

  const { data: sessionsData } = useQuery({
    queryKey: ['auth-sessions'],
    queryFn: () => apiFetch<{ sessions: SessionInfo[] }>('/api/auth/sessions'),
    enabled: section === 'security',
  });

  const saveProfileMutation = useMutation({
    mutationFn: async () => {
      await apiFetch('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim(), timezone }),
      });
      await apiFetch('/api/settings/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ theme, timezone, aiTone, aiMemoryEnabled }),
      });
      await applyTheme(theme, false);
      await refreshMe();
    },
    onSuccess: () => {
      setStatusMessage('Profile and preferences saved.');
      setTimeout(() => setStatusMessage(null), 3000);
    },
  });

  const saveNotificationsMutation = useMutation({
    mutationFn: async () => {
      await apiFetch('/api/settings/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ emailNotifications, reminderNotifications }),
      });
      await refreshMe();
    },
    onSuccess: () => {
      setStatusMessage('Notification preferences saved.');
      setTimeout(() => setStatusMessage(null), 3000);
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth-sessions'] }),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });

  async function onChangePassword(values: ChangePasswordValues) {
    setPasswordStatus(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setPasswordStatus({ ok: true, text: res.message });
      reset();
      queryClient.invalidateQueries({ queryKey: ['auth-sessions'] });
    } catch (err) {
      setPasswordStatus({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Unable to update password.',
      });
    }
  }

  const tabs = [
    { to: '/settings/profile', label: 'Profile & AI', icon: User },
    { to: '/settings/security', label: 'Security & Sessions', icon: Shield },
    { to: '/settings/notifications', label: 'Notifications', icon: Bell },
  ];

  return (
    <div className="space-y-5 md:space-y-6 max-w-5xl">
      <div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
          Settings
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Manage your profile, appearance, AURA preferences, notifications, and account security.
        </p>
      </div>

      {/* Mobile Scrollable Tabs */}
      <nav
        aria-label="Settings sections"
        className="md:hidden flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap inline-flex items-center ${
                isActive || (tab.to === '/settings/profile' && location.pathname === '/settings')
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>

      {/* Tablet & Desktop Side-Nav + Content Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        <aside className="hidden md:block md:col-span-4 desktop:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 space-y-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                    isActive || (tab.to === '/settings/profile' && location.pathname === '/settings')
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </NavLink>
            );
          })}
        </aside>

        <div className="md:col-span-8 desktop:col-span-9 space-y-5">
          {statusMessage && (
            <div className="flex items-center gap-2 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-sm text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {section === 'profile' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
                <Input label="Email address" value={user?.email || ''} disabled />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Time zone
                  </label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {!TIMEZONES.includes(timezone) && <option value={timezone}>{timezone}</option>}
                    {TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Theme
                  </label>
                  <select
                    value={theme}
                    onChange={(e) => setTheme(e.target.value as 'light' | 'dark' | 'system')}
                    className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="system">System default</option>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  AURA Assistant Preferences
                </h3>
                <div className="space-y-4">
                  <div className="space-y-1.5 max-w-xs">
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Response style
                    </label>
                    <select
                      value={aiTone}
                      onChange={(e) =>
                        setAiTone(e.target.value as 'concise' | 'balanced' | 'detailed')
                      }
                      className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="concise">Concise</option>
                      <option value="balanced">Balanced</option>
                      <option value="detailed">Detailed</option>
                    </select>
                  </div>

                  <TouchSwitch
                    checked={aiMemoryEnabled}
                    onChange={setAiMemoryEnabled}
                    label="Allow AURA to use saved personal memory"
                    description="Uses your preferences, goals, and routines for more personalized responses."
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  className="w-full sm:w-auto"
                  loading={saveProfileMutation.isPending}
                  onClick={() => saveProfileMutation.mutate()}
                >
                  Save changes
                </Button>
              </div>
            </section>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-indigo-600" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Change Password
                  </h3>
                </div>

                {passwordStatus && (
                  <div
                    className={`p-3 rounded-lg text-sm border ${
                      passwordStatus.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                        : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300'
                    }`}
                  >
                    {passwordStatus.text}
                  </div>
                )}

                <form onSubmit={handleSubmit(onChangePassword)} className="space-y-4 max-w-md">
                  <Input
                    label="Current password"
                    type="password"
                    allowPasswordToggle
                    error={errors.currentPassword?.message}
                    {...register('currentPassword')}
                  />
                  <Input
                    label="New password"
                    type="password"
                    allowPasswordToggle
                    error={errors.newPassword?.message}
                    {...register('newPassword')}
                  />
                  <Input
                    label="Confirm new password"
                    type="password"
                    allowPasswordToggle
                    error={errors.confirmPassword?.message}
                    {...register('confirmPassword')}
                  />
                  <Button type="submit" loading={isSubmitting} className="w-full sm:w-auto">
                    Update password
                  </Button>
                </form>
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Active Sessions
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Manage devices currently signed into your AURA AI account
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={async () => {
                      await logout();
                      navigate('/login');
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Log out</span>
                  </Button>
                </div>
                {(sessionsData?.sessions ?? []).map((s) => (
                  <div
                    key={s.id}
                    className="p-4 sm:px-5 flex items-center justify-between gap-4 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {s.user_agent || 'Browser session'}
                        {s.isCurrent ? ' (Current session)' : ''}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        IP: {s.ip_address || 'unknown'} · Last active:{' '}
                        {new Date(s.last_used_at).toLocaleString()}
                      </p>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        onClick={() => revokeSessionMutation.mutate(s.id)}
                        aria-label="Revoke session"
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </section>
            </div>
          )}

          {section === 'notifications' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Notification Preferences
              </h3>
              <div className="space-y-3">
                <TouchSwitch
                  checked={reminderNotifications}
                  onChange={setReminderNotifications}
                  label="In-app reminder alerts"
                  description="Deliver scheduled and recurring reminders directly to your notification banner and drawer."
                />
                <TouchSwitch
                  checked={emailNotifications}
                  onChange={setEmailNotifications}
                  label="Security & account emails"
                  description="Receive password reset and account security notices via configured SMTP."
                />
              </div>
              <div className="flex justify-end">
                <Button
                  className="w-full sm:w-auto"
                  loading={saveNotificationsMutation.isPending}
                  onClick={() => saveNotificationsMutation.mutate()}
                >
                  Save preferences
                </Button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
