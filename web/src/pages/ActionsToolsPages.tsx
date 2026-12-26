import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Check,
  Copy,
  KeyRound,
  Play,
  Plug,
  Plus,
  RotateCcw,
  Trash2,
  Webhook,
  Wrench,
  Zap,
} from 'lucide-react';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, Input, Modal, Panel, StatusPill, Textarea } from '../components/ui';
import { api, relTime } from '../lib/api';

export function ActionsPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [data, setData] = useState<{ tools: any[]; api_keys: any[]; deliveries: any[] }>({ tools: [], api_keys: [], deliveries: [] });
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [newKeyPlain, setNewKeyPlain] = useState('');
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mcpForm, setMcpForm] = useState({ name: '', endpoint_url: '' });
  const [copied, setCopied] = useState(false);

  const load = () => api(`/api/bots/${id}/actions`).then(setData);
  useEffect(() => {
    load();
  }, [id]);

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ plaintext_key: string }>(`/api/bots/${id}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name: keyName }),
    });
    setNewKeyPlain(res.plaintext_key);
    setKeyName('');
    load();
  }

  async function revokeKey(keyId: string) {
    await api(`/api/bots/${id}/api-keys/${keyId}`, { method: 'DELETE' });
    load();
  }

  async function saveMcp(e: React.FormEvent) {
    e.preventDefault();
    await api(`/api/bots/${id}/tools`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'mcp', name: mcpForm.name, endpoint_url: mcpForm.endpoint_url, method: 'POST' }),
    });
    setMcpOpen(false);
    setMcpForm({ name: '', endpoint_url: '' });
    load();
  }

  const httpTools = data.tools.filter((t) => t.kind !== 'mcp');
  const mcpServers = data.tools.filter((t) => t.kind === 'mcp');

  return (
    <AppShell
      user={user}
      botId={id}
      title="Actions & channels"
      subtitle="HTTP tools, MCP servers, API keys, and signed outbound webhooks"
      actions={
        <>
          <Link to={`/bots/${id}/actions/tools`}>
            <Button variant="secondary" size="sm">
              <Wrench className="w-3.5 h-3.5" /> HTTP tools &amp; webhooks
            </Button>
          </Link>
          <Button variant="primary" size="sm" onClick={() => { setNewKeyPlain(''); setKeyOpen(true); }}>
            <KeyRound className="w-3.5 h-3.5" /> Create API key
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* HTTP Tools */}
        <Panel className="p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-accent-text" />
              <h2 className="text-sm font-semibold text-fg">HTTP actions</h2>
            </div>
            <Link to={`/bots/${id}/actions/tools`}><Button variant="secondary" size="sm">Manage</Button></Link>
          </div>
          {httpTools.length === 0 ? (
            <p className="text-xs text-fg-muted">No HTTP actions configured yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {httpTools.map((t) => (
                <div key={t.id} className="rounded-lg border border-border-subtle p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-fg">{t.name}</div>
                    <div className="text-xs font-mono text-fg-muted truncate">{t.method} {t.endpoint_url}</div>
                  </div>
                  <StatusPill label={t.enabled ? 'Active' : 'Paused'} tone={t.enabled ? 'ok' : 'neutral'} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* MCP Servers */}
        <Panel className="p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-accent-text" />
              <h2 className="text-sm font-semibold text-fg">MCP servers</h2>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setMcpOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> Connect MCP
            </Button>
          </div>
          {mcpServers.length === 0 ? (
            <p className="text-xs text-fg-muted">Connect any Model Context Protocol endpoint to expose external tools.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {mcpServers.map((m) => (
                <div key={m.id} className="rounded-lg border border-border-subtle p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-fg">{m.name}</div>
                    <div className="text-xs font-mono text-fg-muted truncate">{m.endpoint_url}</div>
                  </div>
                  <Badge tone="accent">MCP</Badge>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* Channels */}
        <Panel className="p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-accent-text" />
            <h2 className="text-sm font-semibold text-fg">Messaging channels</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-border-subtle p-3.5 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-fg">Slack bot</span>
                <Badge tone="neutral">Webhook</Badge>
              </div>
              <p className="text-xs text-fg-secondary">Point Slack Events API to <code className="font-mono">/v1/chat/completions</code> with a bot key.</p>
            </div>
            <div className="rounded-lg border border-border-subtle p-3.5 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-fg">Telegram</span>
                <Badge tone="neutral">Webhook</Badge>
              </div>
              <p className="text-xs text-fg-secondary">Bridge Telegram updates through an outbound HMAC webhook worker.</p>
            </div>
          </div>
        </Panel>

        {/* API Keys */}
        <Panel className="p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent-text" />
              <h2 className="text-sm font-semibold text-fg">OpenAI-compatible API keys</h2>
            </div>
            <Badge tone="neutral">POST /v1/chat/completions</Badge>
          </div>
          {data.api_keys.length === 0 ? (
            <p className="text-xs text-fg-muted">No active API keys. Create one to call this bot from external apps.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.api_keys.map((k) => (
                <div key={k.id} className="rounded-lg border border-border-subtle p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-fg">{k.name}</div>
                    <div className="text-xs font-mono text-fg-muted">{k.prefix}•••••••• · Used {relTime(k.last_used_at)}</div>
                  </div>
                  <Button variant="danger-soft" size="sm" onClick={() => revokeKey(k.id)}>Revoke</Button>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Shown-once API Key Modal */}
      <Modal open={keyOpen} title="Create API key" onClose={() => setKeyOpen(false)}>
        {newKeyPlain ? (
          <div className="flex flex-col gap-3">
            <div className="rounded-lg bg-warn-bg text-warn p-3 text-xs font-medium">
              Copy this key now. For security, SiteLM only stores an encrypted fingerprint and will never show it again.
            </div>
            <div className="rounded-lg bg-subtle border border-border p-3 font-mono text-xs text-fg break-all">{newKeyPlain}</div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { navigator.clipboard?.writeText(newKeyPlain); setCopied(true); }}>
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy key'}
              </Button>
              <Button variant="primary" onClick={() => setKeyOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={createKey} className="flex flex-col gap-4">
            <Input label="Key label" required value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="Production docs backend" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setKeyOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Generate key</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={mcpOpen} title="Connect MCP server" onClose={() => setMcpOpen(false)}>
        <form onSubmit={saveMcp} className="flex flex-col gap-4">
          <Input label="Server name" required value={mcpForm.name} onChange={(e) => setMcpForm({ ...mcpForm, name: e.target.value })} placeholder="Linear MCP" />
          <Input label="Endpoint URL" required value={mcpForm.endpoint_url} onChange={(e) => setMcpForm({ ...mcpForm, endpoint_url: e.target.value })} placeholder="https://mcp.internal/sse" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMcpOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Connect</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export function ToolsWebhooksPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [data, setData] = useState<{ tools: any[]; deliveries: any[] }>({ tools: [], deliveries: [] });
  const [form, setForm] = useState({ name: '', description: '', method: 'GET', endpoint_url: '', schema: '{\n  "type": "object",\n  "properties": {}\n}' });
  const [whUrl, setWhUrl] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => api(`/api/bots/${id}/actions`).then(setData);
  useEffect(() => {
    load();
  }, [id]);

  async function saveTool(e: React.FormEvent) {
    e.preventDefault();
    let parsed: any = {};
    try {
      parsed = JSON.parse(form.schema);
    } catch {
      setNotice('Invalid JSON schema.');
      return;
    }
    await api(`/api/bots/${id}/tools`, {
      method: 'POST',
      body: JSON.stringify({ name: form.name, description: form.description, method: form.method, endpoint_url: form.endpoint_url, input_schema: parsed }),
    });
    setForm({ name: '', description: '', method: 'GET', endpoint_url: '', schema: '{\n  "type": "object",\n  "properties": {}\n}' });
    setNotice('HTTP tool saved.');
    load();
  }

  async function testTool(toolId: string) {
    const res = await api<{ status: string }>(`/api/bots/${id}/tools/${toolId}/test`, { method: 'POST' });
    setNotice(res.status);
    load();
  }

  async function deleteTool(toolId: string) {
    await api(`/api/bots/${id}/tools/${toolId}`, { method: 'DELETE' });
    load();
  }

  async function addWebhook(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ signing_secret: string }>(`/api/bots/${id}/webhooks`, {
      method: 'POST',
      body: JSON.stringify({ url: whUrl, events: ['lead.created', 'conversation.escalated'] }),
    });
    setWhUrl('');
    setNotice(`Webhook added. HMAC secret: ${res.signing_secret}`);
  }

  async function replay(delivId: string) {
    await api(`/api/bots/${id}/webhooks/deliveries/${delivId}/replay`, { method: 'POST' });
    setNotice('Webhook delivery queued for replay.');
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="HTTP tools & webhooks"
      subtitle="Define structured function calls and inspect HMAC-SHA256 webhook deliveries"
    >
      {notice && <div className="mb-4 rounded-lg bg-accent-soft border border-accent-border text-accent-text px-3.5 py-2 text-xs font-mono">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg flex items-center gap-2"><Wrench className="w-4 h-4 text-accent-text" /> Add HTTP tool</h2>
          <form onSubmit={saveTool} className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <Input label="Tool name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="lookup_order_status" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-fg">Method</label>
                <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} className="h-10 rounded-lg border border-border bg-surface px-2 text-xs font-semibold text-fg">
                  <option>GET</option>
                  <option>POST</option>
                </select>
              </div>
            </div>
            <Input label="Endpoint URL" required value={form.endpoint_url} onChange={(e) => setForm({ ...form, endpoint_url: e.target.value })} placeholder="https://api.example.com/orders/{id}" />
            <Input label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Checks live shipping status" />
            <Textarea label="Input JSON schema" rows={4} className="font-mono text-xs" value={form.schema} onChange={(e) => setForm({ ...form, schema: e.target.value })} />
            <Button type="submit" variant="primary" className="self-start"><Plus className="w-3.5 h-3.5" /> Save tool</Button>
          </form>

          {data.tools.length > 0 && (
            <div className="border-t border-border-subtle pt-4 flex flex-col gap-2">
              {data.tools.map((t) => (
                <div key={t.id} className="rounded-lg border border-border-subtle p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-fg">{t.name}</div>
                    <div className="text-xs font-mono text-fg-muted truncate">{t.method} {t.endpoint_url}</div>
                    {t.last_test_status && <div className="text-[11px] text-ok mt-0.5">{t.last_test_status}</div>}
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <Button variant="secondary" size="sm" onClick={() => testTool(t.id)}><Play className="w-3 h-3" /> Test</Button>
                    <Button variant="ghost" size="sm" onClick={() => deleteTool(t.id)}><Trash2 className="w-3.5 h-3.5 text-danger" /></Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg flex items-center gap-2"><Webhook className="w-4 h-4 text-accent-text" /> Outbound webhooks</h2>
          <form onSubmit={addWebhook} className="flex gap-2 items-end">
            <Input label="Endpoint URL" required value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://hooks.acme.io/sitelm" />
            <Button type="submit" variant="primary" className="h-10">Add</Button>
          </form>

          <div className="border-t border-border-subtle pt-3">
            <h3 className="text-xs font-semibold text-fg-secondary mb-2">Recent deliveries</h3>
            {data.deliveries.length === 0 ? (
              <p className="text-xs text-fg-muted">No webhook deliveries recorded yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {data.deliveries.map((d) => (
                  <div key={d.id} className="rounded-lg border border-border-subtle p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge tone={d.http_status >= 200 && d.http_status < 300 ? 'ok' : 'danger'}>{d.http_status || 'ERR'}</Badge>
                        <span className="font-semibold text-fg">{d.event}</span>
                        <span className="text-fg-muted tnum">{d.duration_ms}ms</span>
                      </div>
                      <div className="font-mono text-fg-muted truncate mt-1">{d.endpoint_url}</div>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => replay(d.id)}>
                      <RotateCcw className="w-3 h-3" /> Replay
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
}
