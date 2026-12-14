import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Plus, Trash2, Unplug } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Button, Input, Modal } from '../components/ui/Components';

interface IntegrationItem {
  provider: string;
  name: string;
  description: string;
  configured: boolean;
  requiredEnv: string[];
  details?: string | null;
  connection: {
    id: string;
    account_email: string | null;
    scopes: string;
    status: string;
  } | null;
}

interface AutomationRule {
  id: string;
  name: string;
  trigger_type: string;
  action_type: string;
  is_enabled: number;
  created_at: string;
}

interface AuditEntry {
  id: string;
  action: string;
  resource_type: string;
  metadata_json: string;
  created_at: string;
}

export function IntegrationsPage() {
  const queryClient = useQueryClient();
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [triggerType, setTriggerType] = useState<
    'task_overdue' | 'daily_digest' | 'reminder_created' | 'chat_command'
  >('daily_digest');
  const [actionType, setActionType] = useState<
    'create_notification' | 'create_task' | 'summarize_tasks'
  >('create_notification');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: intData, isLoading } = useQuery({
    queryKey: ['integrations'],
    queryFn: () => apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations'),
  });

  const { data: autoData } = useQuery({
    queryKey: ['automation'],
    queryFn: () =>
      apiFetch<{ rules: AutomationRule[]; auditLogs: AuditEntry[] }>('/api/automation/rules'),
  });

  const disconnectMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/integrations/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['integrations'] }),
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/automation/rules', {
        method: 'POST',
        body: JSON.stringify({ name: ruleName.trim(), triggerType, actionType }),
      }),
    onSuccess: () => {
      setRuleModalOpen(false);
      setRuleName('');
      queryClient.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Unable to create rule'),
  });

  const toggleRuleMutation = useMutation({
    mutationFn: (rule: AutomationRule) =>
      apiFetch(`/api/automation/rules/${rule.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: rule.is_enabled !== 1 }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['automation'] }),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/automation/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['automation'] }),
  });

  async function handleConnectGoogle(provider: string) {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ authorizationUrl: string }>(
        `/api/integrations/google/connect?provider=${encodeURIComponent(provider)}`
      );
      window.location.assign(res.authorizationUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start OAuth flow');
    }
  }

  const integrations = intData?.integrations ?? [];
  const rules = autoData?.rules ?? [];
  const auditLogs = autoData?.auditLogs ?? [];

  return (
    <div className="space-y-6 md:space-y-8">
      <div>
        <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
          Integrations &amp; Automation
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Connect external services securely. Unconfigured providers remain inactive until server
          credentials are supplied.
        </p>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Integrations Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {isLoading ? (
          <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
            Checking integration status...
          </div>
        ) : (
          integrations.map((item) => {
            const isOAuth = item.provider === 'google_calendar' || item.provider === 'gmail';
            const isConnected = Boolean(item.connection);

            return (
              <div
                key={item.provider}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {item.name}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        isConnected
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : item.configured
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isConnected ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{isOAuth ? 'Connected' : 'Configured'}</span>
                        </>
                      ) : item.configured ? (
                        <span>Ready to connect</span>
                      ) : (
                        <span>Not configured</span>
                      )}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{item.description}</p>
                  {item.connection?.account_email && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono break-all">
                      Account: {item.connection.account_email}
                    </p>
                  )}
                  {!item.configured && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono break-all">
                      Required env: {item.requiredEnv.join(', ')}
                    </p>
                  )}
                </div>

                {isOAuth && (
                  <div className="pt-2">
                    {isConnected && item.connection ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full sm:w-auto"
                        onClick={() => disconnectMutation.mutate(item.connection!.id)}
                      >
                        <Unplug className="h-4 w-4" />
                        <span>Disconnect</span>
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        className="w-full sm:w-auto"
                        disabled={!item.configured}
                        onClick={() => handleConnectGoogle(item.provider)}
                      >
                        {item.configured ? 'Connect account' : 'Credentials required'}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Personal Automation Rules & Audit Trail */}
      <div className="grid grid-cols-1 desktop:grid-cols-12 gap-6">
        <section className="desktop:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Automation Rules
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Personal workflow rules scoped strictly to your account
              </p>
            </div>
            <Button size="sm" onClick={() => setRuleModalOpen(true)} className="shrink-0">
              <Plus className="h-4 w-4" />
              <span>Add rule</span>
            </Button>
          </div>

          {rules.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No automation rules configured yet.
            </div>
          ) : (
            rules.map((r) => (
              <div
                key={r.id}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {r.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Trigger: {r.trigger_type.replace(/_/g, ' ')} · Action:{' '}
                    {r.action_type.replace(/_/g, ' ')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => toggleRuleMutation.mutate(r)}
                  >
                    {r.is_enabled === 1 ? 'Enabled' : 'Paused'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => deleteRuleMutation.mutate(r.id)}
                    aria-label="Delete rule"
                    className="h-10 w-10 md:h-9 md:w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="desktop:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-4 sm:p-5">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Automation Audit Trail
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified record of actions executed by AURA on your behalf
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No automation actions recorded yet.
            </div>
          ) : (
            auditLogs.slice(0, 10).map((log) => (
              <div
                key={log.id}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-white font-mono truncate">
                    {log.action}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Resource: {log.resource_type}
                  </p>
                </div>
                <span className="text-slate-400 tabular-nums shrink-0">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </section>
      </div>

      <Modal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title="Create automation rule"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ruleName.trim()) return;
            createRuleMutation.mutate();
          }}
          className="space-y-4"
        >
          <Input
            label="Rule name"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="e.g. Morning task summary"
            required
          />
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Trigger
            </label>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as typeof triggerType)}
              className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="daily_digest">Daily digest</option>
              <option value="task_overdue">Task overdue</option>
              <option value="reminder_created">Reminder created</option>
              <option value="chat_command">Chat command</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Action
            </label>
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as typeof actionType)}
              className="w-full h-11 md:h-10 px-3 text-base md:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="create_notification">Create in-app notification</option>
              <option value="summarize_tasks">Summarize upcoming tasks</option>
              <option value="create_task">Create follow-up task</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRuleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createRuleMutation.isPending}>
              Save rule
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
