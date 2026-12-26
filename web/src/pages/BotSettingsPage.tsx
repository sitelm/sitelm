import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Pause, Play, RefreshCw, Save, Trash2 } from 'lucide-react';
import { AppShell, User } from '../components/AppShell';
import { Button, Input, Modal, Panel, StatusPill, Textarea, ToggleRow } from '../components/ui';
import { api } from '../lib/api';

export function BotSettingsPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [bot, setBot] = useState<any>(null);
  const [providers, setProviders] = useState<any[]>([]);
  const [domainsText, setDomainsText] = useState('');
  const [origEmbed, setOrigEmbed] = useState('');
  const [reindexOpen, setReindexOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    Promise.all([
      api<{ bot: any }>(`/api/bots/${id}`),
      api<{ providers: any[] }>('/api/providers'),
    ]).then(([b, p]) => {
      setBot(b.bot);
      setOrigEmbed(b.bot?.embedding_model || '');
      setDomainsText((b.bot?.allowed_domains || []).join('\n'));
      setProviders(p.providers || []);
    });
  }, [id]);

  if (!bot) {
    return (
      <AppShell user={user} botId={id} title="Bot settings" subtitle="Loading configuration...">
        <div className="text-sm text-fg-muted py-12 text-center">Loading...</div>
      </AppShell>
    );
  }

  async function save(force = false) {
    if (!force && bot.embedding_model !== origEmbed) {
      setReindexOpen(true);
      return;
    }
    setSaving(true);
    try {
      const allowed_domains = domainsText.split('\n').map((s) => s.trim()).filter(Boolean);
      await api(`/api/bots/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: bot.name,
          chat_provider_id: bot.chat_provider_id || '',
          chat_model: bot.chat_model,
          embedding_provider_id: bot.embedding_provider_id || '',
          embedding_model: bot.embedding_model,
          system_prompt: bot.system_prompt,
          strict_grounding: bot.strict_grounding,
          sync_schedule: bot.sync_schedule,
          allowed_domains,
        }),
      });
      if (force) {
        await api(`/api/bots/${id}/reindex`, { method: 'POST' });
        setOrigEmbed(bot.embedding_model);
        setReindexOpen(false);
        setNotice('Settings saved and full vector re-index queued.');
      } else {
        setNotice('Bot settings saved.');
      }
      setTimeout(() => setNotice(''), 3500);
    } finally {
      setSaving(false);
    }
  }

  async function togglePause() {
    const next = bot.status === 'paused' ? 'active' : 'paused';
    await api(`/api/bots/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
    setBot({ ...bot, status: next });
  }

  async function removeBot() {
    await api(`/api/bots/${id}`, { method: 'DELETE' });
    nav('/');
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="Bot settings"
      subtitle="Model routing, grounding guardrails, sync cadence, and destructive controls"
      actions={
        <>
          <StatusPill label={bot.status === 'paused' ? 'Paused' : 'Active'} tone={bot.status === 'paused' ? 'warn' : 'ok'} />
          <Button variant="secondary" size="sm" onClick={togglePause}>
            {bot.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {bot.status === 'paused' ? 'Resume bot' : 'Pause bot'}
          </Button>
          <Button variant="primary" size="sm" onClick={() => save(false)} disabled={saving}>
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save changes'}
          </Button>
        </>
      }
    >
      {notice && <div className="mb-4 rounded-lg bg-ok-bg text-ok px-3.5 py-2 text-xs font-semibold">{notice}</div>}

      <div className="flex flex-col gap-5 max-w-4xl">
        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">Identity &amp; model routing</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Bot name" value={bot.name} onChange={(e) => setBot({ ...bot, name: e.target.value })} />
            <Input label="Public slug" value={bot.slug} disabled helper={`Hosted URL: /chat/${bot.slug}`} />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Chat provider</label>
              <select
                value={bot.chat_provider_id || ''}
                onChange={(e) => setBot({ ...bot, chat_provider_id: e.target.value })}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg"
              >
                <option value="">Workspace default</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.kind})</option>
                ))}
              </select>
            </div>
            <Input label="Chat model" value={bot.chat_model} onChange={(e) => setBot({ ...bot, chat_model: e.target.value })} placeholder="gpt-4.1-mini or qwen3:8b" />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Embedding provider</label>
              <select
                value={bot.embedding_provider_id || ''}
                onChange={(e) => setBot({ ...bot, embedding_provider_id: e.target.value })}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg"
              >
                <option value="">Workspace default</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.kind})</option>
                ))}
              </select>
            </div>
            <Input
              label="Embedding model"
              value={bot.embedding_model}
              onChange={(e) => setBot({ ...bot, embedding_model: e.target.value })}
              helper="Changing this triggers a vector re-index guardrail."
            />
          </div>
        </Panel>

        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">System prompt &amp; grounding</h2>
          <Textarea
            label="System instructions"
            rows={5}
            value={bot.system_prompt}
            onChange={(e) => setBot({ ...bot, system_prompt: e.target.value })}
          />
          <ToggleRow
            title="Strict grounding mode"
            description="Only answer from indexed chunks & verified Q&A. Decline outside questions cleanly."
            checked={bot.strict_grounding}
            onChange={(v) => setBot({ ...bot, strict_grounding: v })}
          />
        </Panel>

        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">Crawling &amp; embed domains</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Auto-sync schedule</label>
              <select
                value={bot.sync_schedule}
                onChange={(e) => setBot({ ...bot, sync_schedule: e.target.value })}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg"
              >
                <option value="manual">Manual only</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <Textarea
              label="Allowed origins (one per line)"
              rows={3}
              className="font-mono text-xs"
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
              placeholder="docs.example.com"
            />
          </div>
        </Panel>

        <Panel className="p-5 border-danger/40 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-danger">
            <AlertTriangle className="w-4 h-4" /> Danger zone
          </div>
          <p className="text-xs text-fg-secondary">Deleting this chatbot permanently removes all indexed sources, embeddings, conversations, leads, and API keys.</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setReindexOpen(true)}>
              <RefreshCw className="w-3.5 h-3.5" /> Force full re-index
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="w-3.5 h-3.5" /> Delete chatbot
            </Button>
          </div>
        </Panel>
      </div>

      {/* Re-index Guardrail Modal */}
      <Modal open={reindexOpen} title="Re-index all embeddings?" onClose={() => setReindexOpen(false)}>
        <div className="flex flex-col gap-4">
          <div className="rounded-lg bg-warn-bg text-warn p-3 text-xs leading-relaxed">
            Changing embedding models or dimensions rebuilds the search index for <strong>{bot.name}</strong>. SiteLM will re-index every page automatically in the background.
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReindexOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => save(true)}>Confirm &amp; re-index</Button>
          </div>
        </div>
      </Modal>

      {/* Destructive Delete Modal */}
      <Modal open={deleteOpen} title={`Delete ${bot.name}?`} onClose={() => setDeleteOpen(false)}>
        <div className="flex flex-col gap-4">
          <p className="text-xs text-fg-secondary">
            Type <strong className="font-mono text-fg">{bot.slug}</strong> to permanently delete this chatbot and all indexed data.
          </p>
          <Input value={confirmSlug} onChange={(e) => setConfirmSlug(e.target.value)} placeholder={bot.slug} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button variant="danger" disabled={confirmSlug !== bot.slug} onClick={removeBot}>Delete permanently</Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
