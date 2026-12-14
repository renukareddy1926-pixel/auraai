import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { BottomSheet, Button, Input, Modal } from '../components/ui/Components';

interface CalendarEvent {
  id: string;
  task_id: string | null;
  linked_task_title?: string | null;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  timezone: string;
  location: string;
}

interface TaskOption {
  id: string;
  title: string;
  status: string;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function CalendarPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [cursorDate, setCursorDate] = useState(() => new Date());

  const [detailEvent, setDetailEvent] = useState<CalendarEvent | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startLocal, setStartLocal] = useState(() => toLocalDateTimeInput(new Date()));
  const [endLocal, setEndLocal] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000))
  );
  const [locationText, setLocationText] = useState('');
  const [taskId, setTaskId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const { data: eventsData, isLoading } = useQuery({
    queryKey: ['calendar'],
    queryFn: () => apiFetch<{ events: CalendarEvent[] }>('/api/calendar'),
  });

  const { data: tasksData } = useQuery({
    queryKey: ['tasks', 'all'],
    queryFn: () => apiFetch<{ tasks: TaskOption[] }>('/api/tasks?view=all'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['calendar'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        startTime: new Date(startLocal).toISOString(),
        endTime: new Date(endLocal).toISOString(),
        timezone: user?.timezone || 'UTC',
        location: locationText.trim(),
        taskId: taskId || null,
      };
      if (editing) {
        return apiFetch(`/api/calendar/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/calendar', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setEditing(null);
      invalidate();
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Unable to save event'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/calendar/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDetailEvent(null);
      invalidate();
    },
  });

  const events = eventsData?.events ?? [];

  const monthDays = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);
    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + idx);
      return d;
    });
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const start = new Date(cursorDate);
    start.setDate(cursorDate.getDate() - cursorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursorDate]);

  function stepCursor(dir: -1 | 1) {
    const next = new Date(cursorDate);
    if (viewMode === 'month') next.setMonth(next.getMonth() + dir);
    else if (viewMode === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setDate(next.getDate() + dir);
    setCursorDate(next);
  }

  function openCreate(day?: Date) {
    const base = day ? new Date(day) : new Date();
    if (day) base.setHours(9, 0, 0, 0);
    const end = new Date(base.getTime() + 60 * 60 * 1000);
    setEditing(null);
    setTitle('');
    setDescription('');
    setStartLocal(toLocalDateTimeInput(base));
    setEndLocal(toLocalDateTimeInput(end));
    setLocationText('');
    setTaskId('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(ev: CalendarEvent) {
    setDetailEvent(null);
    setEditing(ev);
    setTitle(ev.title);
    setDescription(ev.description);
    setStartLocal(toLocalDateTimeInput(new Date(ev.start_time)));
    setEndLocal(toLocalDateTimeInput(new Date(ev.end_time)));
    setLocationText(ev.location);
    setTaskId(ev.task_id || '');
    setFormError(null);
    setModalOpen(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Event title is required');
      return;
    }
    if (new Date(endLocal) <= new Date(startLocal)) {
      setFormError('End time must be after start time');
      return;
    }
    setFormError(null);
    saveMutation.mutate();
  }

  const eventsForDay = (day: Date) =>
    events.filter((ev) => sameDay(new Date(ev.start_time), day));

  const selectedDayEvents = eventsForDay(cursorDate);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Calendar
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
            Plan meetings, focus blocks, and task deadlines ({user?.timezone || 'UTC'}).
          </p>
        </div>
        <Button onClick={() => openCreate(cursorDate)} className="shrink-0">
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">New event</span>
          <span className="sm:hidden">Add</span>
        </Button>
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => setCursorDate(new Date())}>
              Today
            </Button>
            <button
              type="button"
              onClick={() => stepCursor(-1)}
              aria-label="Previous"
              className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => stepCursor(1)}
              aria-label="Next"
              className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white sm:ml-2 truncate">
            {cursorDate.toLocaleDateString(undefined, {
              month: 'long',
              year: 'numeric',
              ...(viewMode === 'day' ? { day: 'numeric' } : {}),
            })}
          </h3>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start sm:self-auto">
          {(['month', 'week', 'day'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`min-h-[36px] md:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors cursor-pointer ${
                viewMode === m
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Calendar Views */}
      {isLoading ? (
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
          Loading calendar...
        </div>
      ) : viewMode === 'month' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div
                  key={d}
                  className="py-2 text-center text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400"
                >
                  <span className="sm:hidden">{d.slice(0, 1)}</span>
                  <span className="hidden sm:inline">{d}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
              {monthDays.map((day) => {
                const inMonth = day.getMonth() === cursorDate.getMonth();
                const isToday = sameDay(day, new Date());
                const isSelected = sameDay(day, cursorDate);
                const dayEvents = eventsForDay(day);

                return (
                  <div
                    key={day.toISOString()}
                    onClick={() => setCursorDate(day)}
                    onDoubleClick={() => openCreate(day)}
                    className={`min-h-[52px] md:min-h-[96px] desktop:min-h-[108px] p-1.5 md:p-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    } ${!inMonth ? 'bg-slate-50/50 dark:bg-slate-950/30 opacity-55' : ''}`}
                  >
                    <div className="flex items-center justify-center md:justify-start">
                      <span
                        className={`inline-flex h-7 w-7 md:h-6 md:w-6 items-center justify-center rounded-full md:rounded-md text-xs font-medium tabular-nums ${
                          isToday
                            ? 'bg-indigo-600 text-white'
                            : isSelected
                              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 md:bg-transparent md:text-indigo-600 md:dark:text-indigo-300'
                              : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {day.getDate()}
                      </span>
                    </div>

                    {/* Mobile Dot Indicators (clean, zero cramped text) */}
                    {dayEvents.length > 0 && (
                      <div className="md:hidden flex items-center justify-center gap-0.5 mt-1">
                        {dayEvents.slice(0, 3).map((ev) => (
                          <span
                            key={ev.id}
                            className="h-1.5 w-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400"
                          />
                        ))}
                      </div>
                    )}

                    {/* Tablet & Desktop Compact Event Bars */}
                    <div className="hidden md:block mt-1.5 space-y-1">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailEvent(ev);
                          }}
                          className="w-full text-left px-1.5 py-1 rounded text-[11px] font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200 truncate cursor-pointer"
                        >
                          {new Date(ev.start_time).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          {ev.title}
                        </button>
                      ))}
                      {dayEvents.length > 3 && (
                        <p className="text-[11px] text-slate-500 px-1 tabular-nums">
                          +{dayEvents.length - 3} more
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile Selected Day Agenda (Always prominent below compact grid) */}
          <section className="md:hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarDays className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {cursorDate.toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </h4>
              </div>
              <Button size="sm" variant="secondary" onClick={() => openCreate(cursorDate)}>
                <Plus className="h-3.5 w-3.5" />
                <span>Add event</span>
              </Button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                No events scheduled for this day.
              </div>
            ) : (
              selectedDayEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setDetailEvent(ev)}
                  className="w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {ev.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                      {new Date(ev.start_time).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      –{' '}
                      {new Date(ev.end_time).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </button>
              ))
            )}
          </section>
        </div>
      ) : viewMode === 'week' ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const isToday = sameDay(day, new Date());
            const dayEvents = eventsForDay(day);
            return (
              <div
                key={day.toISOString()}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col md:min-h-[260px]"
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-medium text-slate-500">
                    {day.toLocaleDateString(undefined, { weekday: 'short' })}
                  </span>
                  <span
                    className={`text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                      isToday ? 'bg-indigo-600 text-white' : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {day.getDate()}
                  </span>
                </div>
                <div className="flex-1 pt-2.5 space-y-2">
                  {dayEvents.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => openCreate(day)}
                      className="w-full py-3 text-xs text-slate-400 hover:text-indigo-500 cursor-pointer"
                    >
                      + Add event
                    </button>
                  ) : (
                    dayEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setDetailEvent(ev)}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer space-y-1"
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {ev.title}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(ev.start_time).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {selectedDayEvents.length === 0 ? (
            <div className="p-8 sm:p-10 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No events scheduled for {cursorDate.toLocaleDateString()}.
              </p>
              <Button variant="secondary" size="sm" onClick={() => openCreate(cursorDate)}>
                Add event for this day
              </Button>
            </div>
          ) : (
            selectedDayEvents.map((ev) => (
              <div
                key={ev.id}
                onClick={() => setDetailEvent(ev)}
                className="p-4 sm:p-5 flex items-start justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{ev.title}</p>
                  {ev.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">{ev.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      {new Date(ev.start_time).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      –{' '}
                      {new Date(ev.end_time).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {ev.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {ev.location}
                        </span>
                      </>
                    )}
                    {ev.linked_task_title && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                          <Link2 className="h-3 w-3" />
                          Task: {ev.linked_task_title}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => openEdit(ev)}
                    aria-label="Edit event"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(ev.id)}
                    aria-label="Delete event"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Event Detail Bottom Sheet */}
      <BottomSheet
        open={Boolean(detailEvent)}
        onClose={() => setDetailEvent(null)}
        title={detailEvent?.title || 'Event details'}
        subtitle={
          detailEvent
            ? new Date(detailEvent.start_time).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })
            : undefined
        }
      >
        {detailEvent && (
          <div className="p-5 space-y-4">
            <div className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2.5 tabular-nums">
                <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                <span>
                  {new Date(detailEvent.start_time).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  –{' '}
                  {new Date(detailEvent.end_time).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              {detailEvent.location && (
                <div className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
                  <span className="break-all">{detailEvent.location}</span>
                </div>
              )}
              {detailEvent.linked_task_title && (
                <div className="flex items-center gap-2.5 text-indigo-600 dark:text-indigo-400">
                  <Link2 className="h-4 w-4 shrink-0" />
                  <span>Linked task: {detailEvent.linked_task_title}</span>
                </div>
              )}
            </div>

            {detailEvent.description && (
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800">
                {detailEvent.description}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="danger"
                size="sm"
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(detailEvent.id)}
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete</span>
              </Button>
              <Button onClick={() => openEdit(detailEvent)}>
                <Pencil className="h-4 w-4" />
                <span>Edit event</span>
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Create / Edit Event Modal (Bottom Sheet on Mobile) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit calendar event' : 'Create calendar event'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
          <Input
            label="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Architecture review"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Start time"
              type="datetime-local"
              value={startLocal}
              onChange={(e) => setStartLocal(e.target.value)}
              required
            />
            <Input
              label="End time"
              type="datetime-local"
              value={endLocal}
              onChange={(e) => setEndLocal(e.target.value)}
              required
            />
          </div>
          <Input
            label="Location or meeting link"
            value={locationText}
            onChange={(e) => setLocationText(e.target.value)}
            placeholder="Optional room or URL"
          />
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Link to task (optional)
            </label>
            <select
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="">No linked task</option>
              {(tasksData?.tasks ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-base md:text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            {editing ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  deleteMutation.mutate(editing.id);
                  setModalOpen(false);
                }}
              >
                Delete
              </Button>
            ) : (
              <div />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveMutation.isPending}>
                {editing ? 'Save event' : 'Create event'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
