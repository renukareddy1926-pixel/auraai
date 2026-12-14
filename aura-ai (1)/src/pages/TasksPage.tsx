import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Button, Input, Modal } from '../components/ui/Components';

interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'completed';
  due_date: string | null;
  due_time: string | null;
  created_at: string;
}

export function TasksPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [view, setView] = useState<'today' | 'upcoming' | 'all' | 'completed'>(
    (searchParams.get('view') as 'today' | 'upcoming' | 'all' | 'completed') || 'all'
  );
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [sortBy, setSortBy] = useState('due_date');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [status, setStatus] = useState<'todo' | 'in_progress' | 'completed'>('todo');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreateModal();
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ['tasks', view, search, priorityFilter, sortBy],
    queryFn: () => {
      const params = new URLSearchParams({ view, sort: sortBy });
      if (search.trim()) params.set('q', search.trim());
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      return apiFetch<{ tasks: TaskItem[] }>(`/api/tasks?${params.toString()}`);
    },
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
        dueDate: dueDate || null,
        dueTime: dueTime || null,
      };
      if (editingTask) {
        return apiFetch(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      setEditingTask(null);
      invalidate();
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Unable to save task'),
  });

  const toggleCompleteMutation = useMutation({
    mutationFn: (task: TaskItem) =>
      apiFetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: task.status === 'completed' ? 'todo' : 'completed',
        }),
      }),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });

  function openCreateModal() {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setPriority('medium');
    setStatus('todo');
    setDueDate('');
    setDueTime('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description);
    setPriority(task.priority);
    setStatus(task.status);
    setDueDate(task.due_date ? task.due_date.slice(0, 10) : '');
    setDueTime(task.due_time ? task.due_time.slice(0, 5) : '');
    setFormError(null);
    setModalOpen(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Task title is required');
      return;
    }
    setFormError(null);
    saveMutation.mutate();
  }

  const tasks = data?.tasks ?? [];

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Tasks
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Organize priorities, track deadlines, or ask AURA to manage items for you.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            aria-label="Toggle search and filters"
            aria-expanded={mobileFiltersOpen}
            className={`md:hidden h-11 px-3 inline-flex items-center gap-1.5 rounded-xl border text-xs font-medium cursor-pointer ${
              mobileFiltersOpen || search || priorityFilter !== 'all'
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Filter</span>
          </button>
          <Button onClick={openCreateModal} className="hidden md:inline-flex">
            <Plus className="h-4 w-4" />
            <span>Add task</span>
          </Button>
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
        {(
          [
            { key: 'all', label: 'All' },
            { key: 'today', label: 'Today' },
            { key: 'upcoming', label: 'Upcoming' },
            { key: 'completed', label: 'Completed' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setView(tab.key)}
            className={`flex-1 sm:flex-initial min-h-[38px] md:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              view === tab.key
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Collapsible Search & Filters on Mobile */}
      <div
        className={`${
          mobileFiltersOpen ? 'grid' : 'hidden md:grid'
        } grid-cols-1 md:grid-cols-12 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 md:p-4`}
      >
        <div className="md:col-span-6 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks by title or notes..."
            className="w-full h-11 md:h-9 pl-9 pr-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          />
        </div>
        <div className="grid grid-cols-2 md:col-span-6 gap-2.5">
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            className="h-11 md:h-9 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort tasks"
            className="h-11 md:h-9 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="due_date">Sort: Due date</option>
            <option value="priority">Sort: Priority</option>
            <option value="created_at">Sort: Newest</option>
          </select>
        </div>
      </div>

      {/* Tasks List / Tablet 2-Column Cards */}
      {isLoading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading tasks...
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">No tasks match this view.</p>
          <Button variant="secondary" size="sm" onClick={openCreateModal}>
            Create your first task
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 desktop:grid-cols-1 gap-3 desktop:gap-0 desktop:rounded-xl desktop:border desktop:border-slate-200 desktop:dark:border-slate-800 desktop:bg-white desktop:dark:bg-slate-900 desktop:divide-y desktop:divide-slate-100 desktop:dark:divide-slate-800">
          {tasks.map((task) => {
            const done = task.status === 'completed';

            return (
              <div
                key={task.id}
                className="rounded-xl desktop:rounded-none border border-slate-200 dark:border-slate-800 desktop:border-0 bg-white dark:bg-slate-900 p-4 sm:p-5 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => toggleCompleteMutation.mutate(task)}
                    aria-label={done ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
                    className="h-11 w-11 -m-2.5 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <span
                      className={`h-5 w-5 rounded-md border flex items-center justify-center transition-colors ${
                        done
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 hover:border-indigo-500'
                      }`}
                    >
                      {done && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>

                  <div className="min-w-0 space-y-1 flex-1 pt-0.5">
                    <p
                      className={`text-sm font-semibold break-words ${
                        done
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {task.title}
                    </p>
                    {task.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                        {task.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                      <span
                        className={`font-medium capitalize ${
                          task.priority === 'urgent' || task.priority === 'high'
                            ? 'text-red-600 dark:text-red-400'
                            : task.priority === 'medium'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {task.priority} priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{task.status.replace('_', ' ')}</span>
                      {task.due_date && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            Due {task.due_date}
                            {task.due_time ? ` ${task.due_time}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(task)}
                    aria-label="Edit task"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(task.id)}
                    aria-label="Delete task"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile Floating Add Task CTA */}
      <button
        type="button"
        onClick={openCreateModal}
        aria-label="Add task"
        className="md:hidden fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 h-13 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-lg flex items-center gap-2 font-medium text-sm transition-transform cursor-pointer"
      >
        <Plus className="h-5 w-5" />
        <span>Add task</span>
      </button>

      {/* Adaptive Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTask ? 'Edit task' : 'Create task'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Prepare weekly sprint notes"
            required
          />
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional details..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base md:text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')
                }
                className="w-full h-11 md:h-10 px-2.5 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Status
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as 'todo' | 'in_progress' | 'completed')
                }
                className="w-full h-11 md:h-10 px-2.5 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Due date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <Input
              label="Due time (optional)"
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              {editingTask ? 'Save changes' : 'Create task'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
