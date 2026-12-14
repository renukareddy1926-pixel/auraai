import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brain,
  Check,
  Copy,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useViewport } from '../hooks/useViewport';
import { apiFetch, getCsrfToken } from '../lib/api';
import { AuraOrb, BottomSheet, Button } from '../components/ui/Components';

interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface PendingAction {
  id: string;
  type: string;
  title: string;
  summary: string;
  status: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  tool_calls_json?: string | null;
  pending_action_json?: string | null;
  created_at: string;
}

interface MemoryItem {
  id: string;
  category: 'preference' | 'project' | 'workflow' | 'profile' | 'general';
  content: string;
  importance: number;
  updated_at: string;
}

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isMobile, isDesktop, isKeyboardOpen, viewportHeight } = useViewport();

  const initialConv = searchParams.get('c');
  const initialPrompt = searchParams.get('prompt');

  const [activeConvId, setActiveConvId] = useState<string | null>(initialConv);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [newMemContent, setNewMemContent] = useState('');
  const [newMemCategory, setNewMemCategory] = useState<
    'preference' | 'project' | 'workflow' | 'profile' | 'general'
  >('preference');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const sentInitialPrompt = useRef(false);

  const { data: convData } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiFetch<{ conversations: Conversation[] }>('/api/chat/conversations'),
  });

  const { data: msgData, isLoading: loadingMessages } = useQuery({
    queryKey: ['conversation-messages', activeConvId],
    queryFn: () =>
      apiFetch<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/chat/conversations/${activeConvId}`
      ),
    enabled: Boolean(activeConvId),
  });

  const { data: memData } = useQuery({
    queryKey: ['memories'],
    queryFn: () => apiFetch<{ memories: MemoryItem[] }>('/api/memory'),
  });

  const conversations = convData?.conversations ?? [];
  const messages = msgData?.messages ?? [];
  const memories = memData?.memories ?? [];

  useEffect(() => {
    if (!activeConvId && conversations.length > 0 && !initialPrompt) {
      setActiveConvId(conversations[0].id);
    }
  }, [activeConvId, conversations, initialPrompt]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText, pendingUserText, isKeyboardOpen]);

  useEffect(() => {
    if (initialPrompt && !sentInitialPrompt.current) {
      sentInitialPrompt.current = true;
      setSearchParams({}, { replace: true });
      void sendMessage(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const createConversation = async () => {
    const res = await apiFetch<{ conversation: Conversation }>('/api/chat/conversations', {
      method: 'POST',
      body: JSON.stringify({ title: 'New conversation' }),
    });
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
    setActiveConvId(res.conversation.id);
    setHistoryDrawerOpen(false);
    return res.conversation.id;
  };

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiFetch(`/api/chat/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      setRenamingId(null);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['conversation-messages', activeConvId] });
    },
  });

  const deleteConversationMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/chat/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: (_res, deletedId) => {
      if (activeConvId === deletedId) setActiveConvId(null);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const retryMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/chat/conversations/${activeConvId}/retry`, {
        method: 'POST',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversation-messages', activeConvId] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Retry failed.'),
  });

  const actionDecisionMutation = useMutation({
    mutationFn: ({ messageId, decision }: { messageId: string; decision: 'confirm' | 'cancel' }) =>
      apiFetch(`/api/chat/messages/${messageId}/action`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversation-messages', activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['automation'] });
    },
  });

  const createMemoryMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/memory', {
        method: 'POST',
        body: JSON.stringify({
          category: newMemCategory,
          content: newMemContent.trim(),
          importance: 2,
        }),
      }),
    onSuccess: () => {
      setNewMemContent('');
      queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
  });

  const deleteMemoryMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/memory/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['memories'] }),
  });

  async function sendMessage(overrideText?: string) {
    const content = (overrideText ?? input).trim();
    if (!content || streaming) return;

    setErrorMsg(null);
    if (!overrideText) setInput('');
    setPendingUserText(content);
    setStreaming(true);
    setStreamingText('');

    try {
      let targetConvId = activeConvId;
      if (!targetConvId) {
        targetConvId = await createConversation();
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const csrf = getCsrfToken();
      if (csrf) headers['X-CSRF-Token'] = csrf;

      const res = await fetch(`/api/chat/conversations/${targetConvId}/messages/stream`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ content }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Unable to stream response from AURA.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        let currentEvent = 'message';
        for (const line of lines) {
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            const raw = line.slice(6);
            try {
              const payload = JSON.parse(raw);
              if (currentEvent === 'delta' && typeof payload.text === 'string') {
                setStreamingText((prev) => prev + payload.text);
              } else if (currentEvent === 'error') {
                setErrorMsg(payload.error || 'AURA encountered an error.');
              }
            } catch {
              // ignore partial frame
            }
          }
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['conversation-messages', targetConvId] });
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
      await queryClient.invalidateQueries({ queryKey: ['reminders'] });
      await queryClient.invalidateQueries({ queryKey: ['notes'] });
      await queryClient.invalidateQueries({ queryKey: ['memories'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setStreaming(false);
      setStreamingText('');
      setPendingUserText(null);
    }
  }

  async function handleCopyMessage(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  const mobileStyle = isMobile
    ? {
        height: `${Math.max(320, viewportHeight - 56 - (isKeyboardOpen ? 0 : 60))}px`,
      }
    : undefined;

  function renderConversationList() {
    return (
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.length === 0 ? (
          <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
            No conversations yet. Start chatting with AURA.
          </p>
        ) : (
          conversations.map((conv) => (
            <div
              key={conv.id}
              className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm transition-colors min-h-[44px] ${
                activeConvId === conv.id
                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              {renamingId === conv.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (renameTitle.trim()) {
                      renameMutation.mutate({ id: conv.id, title: renameTitle.trim() });
                    }
                  }}
                  className="flex-1 flex items-center gap-1.5"
                >
                  <input
                    autoFocus
                    value={renameTitle}
                    onChange={(e) => setRenameTitle(e.target.value)}
                    className="w-full h-8 px-2 text-sm md:text-xs rounded border border-indigo-400 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    aria-label="Save title"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-emerald-600 cursor-pointer shrink-0"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(conv.id);
                      setHistoryDrawerOpen(false);
                    }}
                    className="flex-1 min-w-0 text-left truncate cursor-pointer py-1"
                  >
                    {conv.title}
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0 desktop:opacity-0 desktop:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(conv.id);
                        setRenameTitle(conv.title);
                      }}
                      aria-label="Rename conversation"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteConversationMutation.mutate(conv.id)}
                      aria-label="Delete conversation"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>
    );
  }

  function renderMemoryContent() {
    return (
      <div className="flex flex-col h-full">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newMemContent.trim().length < 2) return;
            createMemoryMutation.mutate();
          }}
          className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-2.5"
        >
          <select
            value={newMemCategory}
            onChange={(e) => setNewMemCategory(e.target.value as typeof newMemCategory)}
            aria-label="Memory category"
            className="w-full h-10 md:h-9 px-2.5 text-base md:text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="preference">Preference</option>
            <option value="project">Project</option>
            <option value="workflow">Workflow</option>
            <option value="profile">Profile</option>
            <option value="general">General</option>
          </select>
          <textarea
            rows={2}
            value={newMemContent}
            onChange={(e) => setNewMemContent(e.target.value)}
            placeholder="e.g. Prefer morning focus blocks before 11am"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-slate-100"
          />
          <Button type="submit" size="sm" className="w-full" loading={createMemoryMutation.isPending}>
            Save memory
          </Button>
        </form>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {memories.length === 0 ? (
            <p className="p-3 text-xs text-slate-500 dark:text-slate-400">
              No saved memories yet. AURA automatically learns important facts or preferences when
              you share them.
            </p>
          ) : (
            memories.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 uppercase tracking-wide">
                    {m.category}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 break-words mt-1 leading-relaxed">
                    {m.content}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteMemoryMutation.mutate(m.id)}
                  aria-label="Delete memory"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      style={mobileStyle}
      className="h-[calc(100dvh-7rem)] desktop:h-[calc(100dvh-7.5rem)] flex gap-0 md:gap-4 min-w-0"
    >
      {/* Tablet & Desktop Conversations Sidebar */}
      <aside className="hidden md:flex w-60 desktop:w-64 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Conversations
          </span>
          <Button size="sm" variant="secondary" onClick={createConversation}>
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </Button>
        </div>
        {renderConversationList()}
      </aside>

      {/* Main AURA Chat Surface */}
      <section className="flex-1 min-w-0 md:rounded-xl md:border md:border-slate-200 md:dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
        {/* Chat Sub-header */}
        <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setHistoryDrawerOpen(true)}
              aria-label="Open conversation history"
              className="md:hidden h-10 w-10 -ml-1 inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <History className="h-4.5 w-4.5" />
            </button>
            <AuraOrb size="sm" thinking={streaming} />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                AURA
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {streaming ? 'Thinking & writing...' : msgData?.conversation?.title || 'Personal AI Assistant'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeConvId && messages.length > 1 && (
              <button
                type="button"
                disabled={streaming || retryMutation.isPending}
                onClick={() => retryMutation.mutate()}
                title="Regenerate last reply"
                aria-label="Regenerate last reply"
                className="h-10 w-10 md:h-8 md:w-8 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={createConversation}
              aria-label="New conversation"
              className="md:hidden h-10 w-10 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
            <Button
              size="sm"
              variant={memoryOpen ? 'primary' : 'secondary'}
              onClick={() => setMemoryOpen((p) => !p)}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Memory</span>
              <span className="tabular-nums">({memories.length})</span>
            </Button>
          </div>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
          {loadingMessages && activeConvId ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading conversation...</p>
          ) : messages.length === 0 && !streaming ? (
            <div className="max-w-lg mx-auto py-8 sm:py-12 text-center space-y-4">
              <div className="flex justify-center">
                <AuraOrb size="lg" />
              </div>
              <div className="space-y-2 px-2">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Hey! I&apos;m AURA, your personal AI assistant.
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  How can I help you today? I can create tasks, schedule reminders, save notes, and
                  remember your personal preferences.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-left">
                {[
                  'Plan my top priorities for today',
                  'Create a task to review the quarterly budget tomorrow',
                  'Remind me to stretch in 30 minutes',
                  'Save a note about my weekly focus goals',
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => sendMessage(suggestion)}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer min-h-[44px]"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              let pendingAction: PendingAction | null = null;
              if (m.pending_action_json) {
                try {
                  pendingAction = JSON.parse(m.pending_action_json);
                } catch {
                  pendingAction = null;
                }
              }

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words overflow-x-auto ${
                      m.role === 'user'
                        ? 'bg-indigo-600 text-white rounded-br-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    {m.content}
                  </div>

                  {pendingAction && (
                    <div className="mt-2 max-w-[90%] sm:max-w-[82%] rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {pendingAction.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {pendingAction.summary}
                      </p>
                      {pendingAction.status === 'pending' ? (
                        <div className="flex items-center gap-2 pt-1">
                          <Button
                            size="sm"
                            onClick={() =>
                              actionDecisionMutation.mutate({ messageId: m.id, decision: 'confirm' })
                            }
                          >
                            Confirm
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              actionDecisionMutation.mutate({ messageId: m.id, decision: 'cancel' })
                            }
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <p className="text-[11px] font-medium capitalize text-indigo-700 dark:text-indigo-300">
                          Status: {pendingAction.status}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 mt-1 px-1">
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(m)}
                        aria-label="Copy AURA response"
                        className="inline-flex items-center gap-1 min-h-[28px] px-1.5 rounded text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {copiedId === m.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500" />
                            <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {streaming && pendingUserText && (
            <div className="flex flex-col items-end">
              <div className="max-w-[90%] sm:max-w-[82%] rounded-2xl rounded-br-sm px-4 py-3 text-sm leading-relaxed bg-indigo-600 text-white whitespace-pre-wrap break-words">
                {pendingUserText}
              </div>
            </div>
          )}

          {streaming && (
            <div className="flex justify-start">
              <div className="max-w-[90%] sm:max-w-[82%] rounded-2xl rounded-bl-sm px-4 py-3 text-sm leading-relaxed bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">
                {streamingText ? (
                  streamingText
                ) : (
                  <div className="flex items-center gap-2 py-0.5" aria-label="AURA is thinking">
                    <span className="h-2 w-2 rounded-full bg-indigo-500 animate-aura-dot-1" />
                    <span className="h-2 w-2 rounded-full bg-indigo-500 animate-aura-dot-2" />
                    <span className="h-2 w-2 rounded-full bg-indigo-500 animate-aura-dot-3" />
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">
                      AURA is thinking
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-center text-red-600 dark:text-red-400 font-medium">
              {errorMsg}
            </p>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Sticky Keyboard-Aware Message Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className={`p-2.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 ${
            isKeyboardOpen ? 'pb-safe' : ''
          }`}
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={composerRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !isMobile) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Message AURA..."
              className="flex-1 min-h-[44px] max-h-28 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-base md:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            />
            <Button
              type="submit"
              disabled={!input.trim() || streaming}
              aria-label="Send message"
              className="h-11 w-11 md:w-auto md:px-4 rounded-xl shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden md:inline">Send</span>
            </Button>
          </div>
        </form>
      </section>

      {/* Desktop Right Memory Panel */}
      {memoryOpen && (
        <aside className="hidden desktop:flex w-72 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                AURA Memory
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                User-specific persistent context
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMemoryOpen(false)}
              aria-label="Close memory panel"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {renderMemoryContent()}
        </aside>
      )}

      {/* Mobile & Tablet Memory Bottom Sheet */}
      <BottomSheet
        open={memoryOpen && !isDesktop}
        onClose={() => setMemoryOpen(false)}
        title="AURA Memory"
        subtitle="Personal context remembered across conversations"
      >
        {renderMemoryContent()}
      </BottomSheet>

      {/* Mobile Slide-Over Conversation History Drawer */}
      {historyDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs animate-aura-fade-in"
            onClick={() => setHistoryDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10 pt-safe pb-safe">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Conversations
              </span>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="secondary" onClick={createConversation}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>New</span>
                </Button>
                <button
                  type="button"
                  onClick={() => setHistoryDrawerOpen(false)}
                  aria-label="Close conversation history"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {renderConversationList()}
          </aside>
        </div>
      )}
    </div>
  );
}
