import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Clock, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Button, Input, Modal } from '../components/ui/Components';

interface Reminder {
  id: string;
  title: string;
  description: string;
  remind_at: string;
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly';
  is_active: number;
  last_triggered_at: string | null;
}

function defaultRemindInput(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RemindersPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [remindAt, setRemindAt] = useState(defaultRemindInput);
  const [recurrence, setRecurrence] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mobileModalOpen, setMobileModalOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['reminders'],
    queryFn: () => apiFetch<{ reminders: Reminder[] }>('/api/reminders'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['reminders'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/reminders', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          remindAt: new Date(remindAt).toISOString(),
          recurrence,
        }),
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      setRecurrence('none');
      setRemindAt(defaultRemindInput());
      setErrorMsg(null);
      setMobileModalOpen(false);
      invalidate();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to save reminder'),
  });

  const toggleMutation = useMutation({
    mutationFn: (r: Reminder) =>
      apiFetch(`/api/reminders/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: r.is_active !== 1 }),
      }),
    onSuccess: invalidate,
  });

  const snoozeMutation = useMutation({
    mutationFn: (r: Reminder) =>
      apiFetch(`/api/reminders/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          remindAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        }),
      }),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/reminders/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Reminder title is required');
      return;
    }
    createMutation.mutate();
  }

  function renderForm() {
    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
        <Input
          label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Call project lead"
          required
        />
        <Input
          label="Remind at"
          type="datetime-local"
          value={remindAt}
          onChange={(e) => setRemindAt(e.target.value)}
          required
        />
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            Recurrence
          </label>
          <select
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value as typeof recurrence)}
            className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            <option value="none">One-time</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
            Notes (optional)
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Context for notification..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-base md:text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <Button type="submit" loading={createMutation.isPending} className="w-full">
          <Plus className="h-4 w-4" />
          <span>Schedule reminder</span>
        </Button>
      </form>
    );
  }

  const reminders = data?.reminders ?? [];

  return (
    <div className="space-y-5 md:space-y-6">
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Reminders &amp; Notifications
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Background scheduler checks due reminders every 15 seconds and delivers in-app alerts.
          </p>
        </div>
        <Button onClick={() => setMobileModalOpen(true)} className="md:hidden shrink-0">
          <Plus className="h-4 w-4" />
          <span>New</span>
        </Button>
      </div>

      <div className="grid md:grid-cols-12 gap-6 items-start">
        {/* Tablet/Desktop Create Reminder Form */}
        <section className="hidden md:block md:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Schedule a reminder
          </h3>
          {renderForm()}
        </section>

        {/* Reminders List */}
        <section className="md:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4 sm:p-5 flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Scheduled reminders
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {reminders.length} total
            </span>
          </div>

          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Loading reminders...</div>
          ) : reminders.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <Bell className="h-6 w-6 mx-auto text-slate-400" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No reminders yet. Schedule one on the form or ask AURA to remind you.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setMobileModalOpen(true)}
                className="md:hidden"
              >
                Create reminder
              </Button>
            </div>
          ) : (
            reminders.map((r) => (
              <div
                key={r.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white break-words">
                      {r.title}
                    </p>
                    <span
                      className={`text-xs font-medium ${
                        r.is_active === 1
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      · {r.is_active === 1 ? 'Active' : 'Completed / Paused'}
                    </span>
                  </div>
                  {r.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">{r.description}</p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {new Date(r.remind_at).toLocaleString()} ·{' '}
                    {r.recurrence === 'none' ? 'One-time' : `Repeats ${r.recurrence}`}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => snoozeMutation.mutate(r)}
                    title="Snooze 15 minutes"
                    aria-label="Snooze 15 minutes"
                    className="min-h-[40px] md:min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>+15m</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMutation.mutate(r)}
                    aria-label={r.is_active === 1 ? 'Pause reminder' : 'Activate reminder'}
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {r.is_active === 1 ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(r.id)}
                    aria-label="Delete reminder"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      {/* Mobile Bottom-Sheet Reminder Creator */}
      <Modal
        open={mobileModalOpen}
        onClose={() => setMobileModalOpen(false)}
        title="Schedule a reminder"
      >
        {renderForm()}
      </Modal>
    </div>
  );
}
