import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  FileText,
  MessageSquare,
  Plus,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { AuraOrb, Button, CollapsibleSection } from '../components/ui/Components';

interface DashboardData {
  summary?: {
    openTasks: number;
    completedTasks: number;
    overdueTasks: number;
    activeReminders: number;
    notesCount: number;
    memoriesCount: number;
  };
  tasksPreview?: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    due_date: string | null;
    due_time: string | null;
  }>;
  upcomingReminders?: Array<{
    id: string;
    title: string;
    remind_at: string;
    recurrence: string;
  }>;
  todaysEvents?: Array<{
    id: string;
    title: string;
    start_time: string;
    end_time: string;
    location: string;
  }>;
  recentConversations?: Array<{
    id: string;
    title: string;
    updated_at: string;
  }>;
  productivitySeries?: Array<{
    date: string;
    label: string;
    completed: number;
    created: number;
  }>;
}

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quickPrompt, setQuickPrompt] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch<DashboardData>('/api/dashboard'),
  });

  function handleQuickChat(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed) return;
    navigate(`/chat?prompt=${encodeURIComponent(trimmed)}`);
  }

  const firstName = user?.fullName?.split(' ')[0] || 'there';
  const summary = data?.summary;
  const tasksPreview = data?.tasksPreview ?? [];
  const upcomingReminders = data?.upcomingReminders ?? [];
  const todaysEvents = data?.todaysEvents ?? [];
  const recentConversations = data?.recentConversations ?? [];
  const productivitySeries = data?.productivitySeries ?? [];

  const maxDayCount = Math.max(
    1,
    ...productivitySeries.map((d) => Math.max(d.completed, d.created))
  );

  return (
    <div className="space-y-5 md:space-y-6">
      {/* Welcome & Quick AURA Chat Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-col desktop:flex-row desktop:items-center justify-between gap-4 md:gap-5">
          <div className="flex items-start gap-3.5 min-w-0">
            <img
              src="/src/assets/images/aura_assistant_emblem_1797238647777.jpg"
              alt="AURA Assistant Emblem"
              loading="lazy"
              width={48}
              height={48}
              className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                Your Personal AI · Everyday Automation
              </p>
              <h2 className="font-display text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight truncate">
                Welcome back, {firstName}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Hey! I&apos;m AURA, your personal AI assistant. How can I help you today?
              </p>
            </div>
          </div>

          <form onSubmit={handleQuickChat} className="flex gap-2 w-full desktop:max-w-md">
            <div className="relative flex-1 min-w-0">
              <input
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder="Ask AURA anything..."
                className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base md:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>
            <Button type="submit" size="lg" className="shrink-0">
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Ask AURA</span>
            </Button>
          </form>
        </div>

        {/* Quick Actions */}
        <div className="flex md:flex-wrap items-center gap-2 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 overflow-x-auto no-scrollbar">
          {[
            { label: 'Add task', icon: Plus, to: '/tasks?new=1' },
            { label: 'Set reminder', icon: Bell, to: '/reminders' },
            { label: 'Add event', icon: CalendarDays, to: '/calendar' },
            { label: 'New note', icon: FileText, to: '/notes' },
            { label: 'Open AURA', icon: MessageSquare, to: '/chat' },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                onClick={() => navigate(action.to)}
                className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Icon className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Productivity Summary Grid */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4" aria-label="Productivity summary">
        {[
          {
            label: 'Open Tasks',
            value: summary?.openTasks ?? 0,
            hint: summary?.overdueTasks ? `${summary.overdueTasks} overdue` : undefined,
            icon: CheckSquare,
            to: '/tasks',
          },
          {
            label: 'Completed',
            value: summary?.completedTasks ?? 0,
            icon: CheckCircle2,
            to: '/tasks?view=completed',
          },
          {
            label: 'Active Reminders',
            value: summary?.activeReminders ?? 0,
            icon: Bell,
            to: '/reminders',
          },
          {
            label: 'Saved Notes',
            value: summary?.notesCount ?? 0,
            icon: FileText,
            to: '/notes',
          },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <button
              key={metric.label}
              type="button"
              onClick={() => navigate(metric.to)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer min-h-[96px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                  {metric.label}
                </span>
                <Icon className="h-4 w-4 text-slate-400 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {isLoading ? '—' : metric.value}
                </p>
                {metric.hint && (
                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                    {metric.hint}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 desktop:grid-cols-12 gap-4 sm:gap-6">
        {/* Tasks Preview */}
        <CollapsibleSection
          title="Today's & Open Tasks"
          subtitle="Active priorities & deadlines"
          defaultOpen
          className="desktop:col-span-7"
          action={
            <button
              type="button"
              onClick={() => navigate('/tasks')}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {tasksPreview.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                No active tasks right now. Create one in Tasks or ask AURA to add one.
              </div>
            ) : (
              tasksPreview.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigate('/tasks')}
                  className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {t.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 capitalize mt-0.5 tabular-nums">
                      {t.priority} priority · {t.status.replace('_', ' ')}
                      {t.due_date ? ` · Due ${t.due_date}${t.due_time ? ` ${t.due_time}` : ''}` : ''}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600 shrink-0" />
                </button>
              ))
            )}
          </div>
        </CollapsibleSection>

        {/* Upcoming Reminders */}
        <CollapsibleSection
          title="Upcoming Reminders"
          subtitle="Scheduled alerts"
          defaultOpen
          className="desktop:col-span-5"
          action={
            <button
              type="button"
              onClick={() => navigate('/reminders')}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <span>Manage</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {upcomingReminders.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                No upcoming reminders scheduled.
              </div>
            ) : (
              upcomingReminders.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate('/reminders')}
                  className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {r.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {new Date(r.remind_at).toLocaleString()}
                      {r.recurrence !== 'none' ? ` · ${r.recurrence}` : ''}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </CollapsibleSection>

        {/* Today's Schedule */}
        <CollapsibleSection
          title="Today's Schedule"
          subtitle="Calendar events & focus blocks"
          defaultOpen={false}
          className="desktop:col-span-4"
          action={
            <button
              type="button"
              onClick={() => navigate('/calendar')}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <span>Calendar</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {todaysEvents.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                No events scheduled for today.
              </div>
            ) : (
              todaysEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => navigate('/calendar')}
                  className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer min-h-[56px]"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {ev.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {new Date(ev.start_time).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {ev.location ? ` · ${ev.location}` : ''}
                  </p>
                </button>
              ))
            )}
          </div>
        </CollapsibleSection>

        {/* 7-Day Productivity Summary */}
        <CollapsibleSection
          title="7-Day Productivity"
          subtitle="Tasks created vs. completed"
          defaultOpen={false}
          className="desktop:col-span-4"
        >
          <div className="p-4 sm:p-5">
            {productivitySeries.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Activity appears here as you create and complete tasks.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
                  {productivitySeries.map((day) => {
                    const createdH = Math.round((day.created / maxDayCount) * 100);
                    const completedH = Math.round((day.completed / maxDayCount) * 100);
                    return (
                      <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <div className="w-full flex items-end justify-center gap-1 h-20">
                          <div
                            title={`${day.created} created`}
                            style={{ height: `${Math.max(day.created > 0 ? 12 : 4, createdH)}%` }}
                            className="w-2.5 rounded-t bg-slate-300 dark:bg-slate-700 transition-all"
                          />
                          <div
                            title={`${day.completed} completed`}
                            style={{ height: `${Math.max(day.completed > 0 ? 12 : 4, completedH)}%` }}
                            className="w-2.5 rounded-t bg-indigo-600 dark:bg-indigo-400 transition-all"
                          />
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-end gap-4 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-slate-300 dark:bg-slate-700" />
                    Created
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-indigo-600 dark:bg-indigo-400" />
                    Completed
                  </span>
                </div>
              </div>
            )}
          </div>
        </CollapsibleSection>

        {/* Recent AURA Conversations */}
        <CollapsibleSection
          title="Recent AURA Chats"
          subtitle="Jump back into any thread"
          defaultOpen
          className="md:col-span-2 desktop:col-span-4"
          action={
            <button
              type="button"
              onClick={() => navigate('/chat')}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <span>Open AURA</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
        >
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentConversations.length === 0 ? (
              <div className="p-6 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <AuraOrb size="sm" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Start your first conversation with AURA.
                  </p>
                </div>
                <Button size="sm" onClick={() => navigate('/chat')}>
                  Chat
                </Button>
              </div>
            ) : (
              recentConversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate(`/chat?c=${c.id}`)}
                  className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {c.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      Updated {new Date(c.updated_at).toLocaleString()}
                    </p>
                  </div>
                  <MessageSquare className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
              ))
            )}
          </div>
        </CollapsibleSection>
      </div>
    </div>
  );
}
