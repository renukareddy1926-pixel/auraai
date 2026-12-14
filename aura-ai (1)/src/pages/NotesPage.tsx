import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Button, Input } from '../components/ui/Components';

interface NoteItem {
  id: string;
  title: string;
  content: string;
  folder: string;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

export function NotesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [folder, setFolder] = useState('General');
  const [isPinned, setIsPinned] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['notes', search, folderFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (folderFilter !== 'All') params.set('folder', folderFilter);
      return apiFetch<{ notes: NoteItem[]; folders: string[] }>(`/api/notes?${params.toString()}`);
    },
  });

  const notes = data?.notes ?? [];
  const folders = data?.folders ?? [];

  useEffect(() => {
    if (!selectedId && notes.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768) {
      selectNote(notes[0], false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes.length]);

  function selectNote(note: NoteItem, openMobile = true) {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setFolder(note.folder);
    setIsPinned(note.is_pinned === 1);
    setSavedNotice(null);
    if (openMobile) setMobileEditorOpen(true);
  }

  function startNewNote() {
    setSelectedId(null);
    setTitle('');
    setContent('');
    setFolder(folderFilter !== 'All' ? folderFilter : 'General');
    setIsPinned(false);
    setSavedNotice(null);
    setMobileEditorOpen(true);
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['notes'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim() || 'Untitled note',
        content,
        folder: folder.trim() || 'General',
        isPinned,
      };
      if (selectedId) {
        return apiFetch<{ note: NoteItem }>(`/api/notes/${selectedId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<{ note: NoteItem }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (res) => {
      setSelectedId(res.note.id);
      setSavedNotice('Saved');
      setTimeout(() => setSavedNotice(null), 1500);
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notes/${id}`, { method: 'DELETE' }),
    onSuccess: (_res, deletedId) => {
      if (selectedId === deletedId) {
        setSelectedId(null);
        setTitle('');
        setContent('');
        setMobileEditorOpen(false);
      }
      invalidate();
    },
  });

  const activeNote = notes.find((n) => n.id === selectedId) || null;

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Notes &amp; Personal Knowledge
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Private notes organized by folder. AURA can search and summarize them on request.
          </p>
        </div>
        <Button onClick={startNewNote} className="shrink-0">
          <Plus className="h-4 w-4" />
          <span className="hidden sm:inline">New note</span>
          <span className="sm:hidden">New</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 md:min-h-[540px]">
        {/* Left Notes List (Hidden on Mobile while editing a note) */}
        <section
          className={`${
            mobileEditorOpen ? 'hidden md:flex' : 'flex'
          } md:col-span-5 desktop:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col overflow-hidden`}
        >
          <div className="p-3.5 space-y-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes..."
                className="w-full h-11 md:h-9 pl-9 pr-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              />
            </div>
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              aria-label="Filter by folder"
              className="w-full h-10 md:h-8 px-2.5 text-sm md:text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
            >
              <option value="All">All folders</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <div className="p-4 text-sm text-slate-500">Loading notes...</div>
            ) : notes.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <FileText className="h-5 w-5 mx-auto text-slate-400" />
                <p className="text-xs text-slate-500 dark:text-slate-400">No notes found.</p>
                <Button size="sm" variant="secondary" onClick={startNewNote}>
                  Create a note
                </Button>
              </div>
            ) : (
              notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => selectNote(n)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer min-h-[76px] ${
                    selectedId === n.id
                      ? 'bg-indigo-50/70 dark:bg-indigo-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {n.title}
                    </p>
                    {n.is_pinned === 1 && (
                      <Pin className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                    {n.content || 'Empty note'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1.5 tabular-nums">
                    {n.folder} · {new Date(n.updated_at).toLocaleDateString()}
                  </p>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Right Note Editor (Full-screen single-column card on Mobile when active) */}
        <section
          className={`${
            mobileEditorOpen ? 'flex' : 'hidden md:flex'
          } md:col-span-7 desktop:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 flex-col space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileEditorOpen(false)}
                className="md:hidden min-h-[40px] px-2.5 -ml-1 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Notes</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPinned((p) => !p)}
                className={`min-h-[40px] md:min-h-0 md:h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  isPinned
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                <span>{isPinned ? 'Pinned' : 'Pin'}</span>
              </button>

              <input
                type="text"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                aria-label="Folder"
                placeholder="Folder"
                className="h-10 md:h-8 px-2.5 text-sm md:text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 w-28 sm:w-32"
              />
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {savedNotice && (
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {savedNotice}
                </span>
              )}
              {selectedId && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => deleteMutation.mutate(selectedId)}
                >
                  <Trash2 className="h-4 w-4 text-red-500" />
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                loading={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {selectedId ? 'Save note' : 'Create note'}
              </Button>
            </div>
          </div>

          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Note title..."
            className="text-base font-semibold"
          />

          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write your note, meeting summary, or personal knowledge here..."
            className="flex-1 min-h-[280px] sm:min-h-[320px] w-full resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/50 p-4 text-base md:text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          />

          {activeNote && (
            <div className="text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span>Created {new Date(activeNote.created_at).toLocaleString()}</span>
              <span>Updated {new Date(activeNote.updated_at).toLocaleString()}</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
