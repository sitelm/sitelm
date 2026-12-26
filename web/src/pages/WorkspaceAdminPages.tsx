import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Download,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Server,
  Shield,
  Sun,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, Input, Modal, Panel, StatusPill, ToggleRow } from '../components/ui';
import { api, applyTheme, relTime } from '../lib/api';

export function ProvidersPage({ user }: { user: User }) {
  const [providers, setProviders] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', kind: 'openai', base_url: '', api_key: '', chat_models: 'gpt-4.1-mini', embedding_models: 'text-embedding-3-small' });
  const [notice, setNotice] = useState('');
  const [testing, setTesting] = useState('');

  const load = () => api<{ providers: any[] }>('/api/providers').then((d) => setProviders(d.providers || []));
  useEffect(() => {
    load();
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await api('/api/providers', {
      method: 'POST',
      body: JSON.stringify({
        name: form.name,
        kind: form.kind,
        base_url: form.base_url,
        api_key: form.api_key,
        chat_models: form.chat_models.split(',').map((s) => s.trim()).filter(Boolean),
        embedding_models: form.embedding_models.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    });
    setOpen(false);
    setForm({ name: '', kind: 'openai', base_url: '', api_key: '', chat_models: 'gpt-4.1-mini', embedding_models: 'text-embedding-3-small' });
    load();
  }

  async function test(id: string) {
    setTesting(id);
    setNotice('');
    try {
      const res = await api<{ latency_ms: number }>(`/api/providers/${id}/test`, { method: 'POST' });
      setNotice(`Connection verified in ${res.latency_ms} ms.`);
      load();
    } catch (err: any) {
      setNotice(`Test failed: ${err.message}`);
    } finally {
      setTesting('');
    }
  }

  async function del(id: string) {
    await api(`/api/providers/${id}`, { method: 'DELETE' });
    load();
  }

  return (
    <AppShell
      user={user}
      title="AI providers"
      subtitle="Bring your own OpenAI, Anthropic, Gemini, Ollama, or OpenAI-compatible endpoint"
      actions={
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          <Plus className="w-3.5 h-3.5" /> Add provider
        </Button>
      }
    >
      {notice && <div className="mb-4 rounded-lg bg-accent-soft border border-accent-border text-accent-text px-3.5 py-2 text-xs font-semibold">{notice}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {providers.map((p) => (
          <Panel key={p.id} className="p-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-subtle text-accent-text flex items-center justify-center">
                  <Cpu className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-fg">{p.name}</div>
                  <div className="text-xs text-fg-muted uppercase font-mono">{p.kind}</div>
                </div>
              </div>
              <StatusPill label={p.status || 'configured'} tone={p.status === 'connected' ? 'ok' : p.status === 'error' ? 'danger' : 'neutral'} />
            </div>
            <div className="text-xs font-mono text-fg-secondary truncate">{p.base_url || 'Default API endpoint'}</div>
            <div className="flex flex-wrap gap-1.5">
              {(p.chat_models || []).slice(0, 2).map((m: string) => <Badge key={m} tone="accent">{m}</Badge>)}
              {(p.embedding_models || []).slice(0, 1).map((m: string) => <Badge key={m} tone="neutral">{m}</Badge>)}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-border-subtle mt-auto text-xs text-fg-muted">
              <span className="tnum">{p.last_latency_ms ? `${p.last_latency_ms} ms` : p.has_key ? 'Key encrypted' : 'No key required'}</span>
              <div className="flex gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => test(p.id)} disabled={testing === p.id}>
                  {testing === p.id ? 'Testing...' : 'Test'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => del(p.id)}><Trash2 className="w-3.5 h-3.5 text-danger" /></Button>
              </div>
            </div>
          </Panel>
        ))}
      </div>

      <Modal open={open} title="Add AI provider" onClose={() => setOpen(false)}>
        <form onSubmit={add} className="flex flex-col gap-3">
          <Input label="Display name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Local Ollama" />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-fg">Provider type</label>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg">
              <option value="openai">OpenAI</option>
              <option value="ollama">Ollama (Local)</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai_compat">OpenAI-compatible</option>
            </select>
          </div>
          <Input label="Base URL (optional for cloud)" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="http://ollama:11434" />
          <Input label="API key (encrypted key vault)" type="password" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} placeholder="sk-..." />
          <Input label="Chat models (comma separated)" value={form.chat_models} onChange={(e) => setForm({ ...form, chat_models: e.target.value })} />
          <Input label="Embedding models (comma separated)" value={form.embedding_models} onChange={(e) => setForm({ ...form, embedding_models: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save provider</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export function TeamPage({ user }: { user: User }) {
  const [data, setData] = useState<{ members: any[]; invites: any[] }>({ members: [], invites: [] });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('agent');
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const load = () => api('/api/team').then(setData);
  useEffect(() => {
    load();
  }, []);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ invite_url: string }>('/api/team/invite', {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    });
    setInviteUrl(res.invite_url);
    setEmail('');
    load();
  }

  return (
    <AppShell user={user} title="Team & roles" subtitle="Role-based access control with copyable SMTP-less invite links">
      <div className="flex flex-col gap-5 max-w-4xl">
        <Panel className="p-5 flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-fg flex items-center gap-2"><UserPlus className="w-4 h-4 text-accent-text" /> Invite teammate</h2>
          <form onSubmit={invite} className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[220px]">
              <Input label="Email address" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@company.com" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Role</label>
              <select value={role} onChange={(e) => setRole(e.target.value)} className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg">
                <option value="agent">Agent</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <Button type="submit" variant="primary" className="h-10">Create invite link</Button>
          </form>
          {inviteUrl && (
            <div className="rounded-lg bg-ok-bg text-ok p-3 flex items-center justify-between gap-3 text-xs">
              <span className="font-mono break-all">{inviteUrl}</span>
              <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(inviteUrl); setCopied(true); }}>
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          )}
        </Panel>

        <Panel className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border-subtle text-sm font-semibold text-fg">Workspace members</div>
          <table className="w-full text-left text-[13px]">
            <thead className="bg-subtle text-xs font-semibold text-fg-secondary border-b border-border-subtle">
              <tr>
                <th className="px-5 py-2.5">Member</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-5 py-2.5 text-right">Last active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.members.map((m) => (
                <tr key={m.id}>
                  <td className="px-5 py-3">
                    <div className="font-semibold text-fg">{m.name}</div>
                    <div className="text-xs text-fg-muted">{m.email}</div>
                  </td>
                  <td className="px-4 py-3"><Badge tone={m.role === 'owner' ? 'accent' : 'neutral'}>{m.role}</Badge></td>
                  <td className="px-4 py-3"><StatusPill label="Active" tone="ok" /></td>
                  <td className="px-5 py-3 text-right text-xs text-fg-muted">{relTime(m.last_active_at)}</td>
                </tr>
              ))}
              {data.invites.map((i) => (
                <tr key={i.id}>
                  <td className="px-5 py-3 text-fg-secondary">{i.email}</td>
                  <td className="px-4 py-3"><Badge tone="neutral">{i.role}</Badge></td>
                  <td className="px-4 py-3"><StatusPill label="Pending invite" tone="warn" /></td>
                  <td className="px-5 py-3 text-right text-xs text-fg-muted">Expires {relTime(i.expires_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </AppShell>
  );
}

export function SystemPage({ user }: { user: User }) {
  const [sys, setSys] = useState<any>(null);
  const load = () => api('/api/system').then(setSys);
  useEffect(() => {
    load();
  }, []);

  async function patch(body: Record<string, any>) {
    await api('/api/system/settings', { method: 'PATCH', body: JSON.stringify(body) });
    load();
  }

  async function retryFailed() {
    await api('/api/system/jobs/retry-failed', { method: 'POST' });
    load();
  }

  const rt = sys?.runtime;
  const st = sys?.settings;

  return (
    <AppShell
      user={user}
      title="System & backups"
      subtitle="Workspace health, search database status, background jobs, and portable backup"
      actions={
        <a href="/api/system/backup">
          <Button variant="primary" size="sm">
            <Download className="w-3.5 h-3.5" /> Download .json.gz backup
          </Button>
        </a>
      }
    >
      {!sys ? (
        <div className="text-sm text-fg-muted py-12 text-center">Loading runtime status...</div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Panel className="p-4">
              <div className="text-xs text-fg-secondary flex items-center justify-between">Runtime <Server className="w-4 h-4 text-ok" /></div>
              <div className="text-xl font-bold text-fg tnum mt-1">v{rt.version}</div>
              <div className="text-xs text-fg-muted tnum">{rt.mem_mb} MB RAM · {Math.floor(rt.uptime_seconds / 60)}m uptime</div>
            </Panel>
            <Panel className="p-4">
              <div className="text-xs text-fg-secondary">Search database</div>
              <div className="text-xl font-bold text-fg tnum mt-1">Online</div>
              <div className="text-xs text-ok font-semibold">Search index healthy</div>
            </Panel>
            <Panel className="p-4">
              <div className="text-xs text-fg-secondary">Active queue jobs</div>
              <div className="text-xl font-bold text-fg tnum mt-1">{rt.active_jobs}</div>
              <div className="text-xs text-fg-muted">Background sync queue</div>
            </Panel>
            <Panel className="p-4">
              <div className="text-xs text-fg-secondary">Failed jobs</div>
              <div className="text-xl font-bold text-fg tnum mt-1">{rt.failed_jobs}</div>
              {rt.failed_jobs > 0 ? (
                <button onClick={retryFailed} className="text-xs text-accent-text font-semibold cursor-pointer">Retry all failed</button>
              ) : (
                <div className="text-xs text-ok">Queue healthy</div>
              )}
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Panel className="p-5 flex flex-col gap-4">
              <h2 className="text-sm font-semibold text-fg flex items-center gap-2"><Shield className="w-4 h-4 text-accent-text" /> Guardrails &amp; crawler</h2>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-fg">Crawler engine</label>
                <select value={st.crawler_mode} onChange={(e) => patch({ crawler_mode: e.target.value })} className="h-10 rounded-lg border border-border bg-surface px-3 text-[13px] text-fg">
                  <option value="native">Native Go HTTP crawler (zero sidecar)</option>
                  <option value="browser">Optional headless browser sidecar</option>
                </select>
              </div>
              <ToggleRow title="Cloudflare Turnstile" description="Protect public widget endpoints against automated abuse" checked={st.turnstile_enabled} onChange={(v) => patch({ turnstile_enabled: v })} />
              <ToggleRow title="PII redaction" description="Mask emails & card patterns before LLM prompt assembly" checked={st.pii_redaction_enabled} onChange={(v) => patch({ pii_redaction_enabled: v })} />
              <ToggleRow title="Daily snapshot reminder" description="Track daily backup schedule in system health" checked={st.daily_backup_enabled} onChange={(v) => patch({ daily_backup_enabled: v })} />
            </Panel>

            <Panel className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between">
                <span className="text-sm font-semibold text-fg">Recent background jobs</span>
                <Button variant="ghost" size="sm" onClick={load}><RefreshCw className="w-3.5 h-3.5" /></Button>
              </div>
              {(sys.jobs || []).length === 0 ? (
                <div className="p-6 text-xs text-fg-muted text-center">No jobs queued yet.</div>
              ) : (
                <div className="divide-y divide-border-subtle max-h-[320px] overflow-y-auto">
                  {sys.jobs.map((j: any) => (
                    <div key={j.id} className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-fg">{j.kind}</div>
                        <div className="text-fg-muted truncate font-mono">{j.target}</div>
                      </div>
                      <StatusPill label={j.status} tone={j.status === 'done' ? 'ok' : j.status === 'failed' ? 'danger' : 'accent'} />
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export function AccountPage({ user, onUserUpdate }: { user: User; onUserUpdate: (u: User | null) => void }) {
  const [name, setName] = useState(user.name);
  const [theme, setTheme] = useState(user.theme || localStorage.getItem('sitelm_theme') || 'system');
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [sessions, setSessions] = useState<any[]>([]);
  const [notice, setNotice] = useState('');

  const loadSessions = () => api<{ sessions: any[] }>('/api/auth/sessions').then((d) => setSessions(d.sessions || []));
  useEffect(() => {
    loadSessions();
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ user: User }>('/api/auth/account', { method: 'PATCH', body: JSON.stringify({ name, theme }) });
    applyTheme(theme);
    onUserUpdate(res.user);
    setNotice('Account saved.');
  }

  async function pickTheme(t: string) {
    setTheme(t);
    applyTheme(t);
    const res = await api<{ user: User }>('/api/auth/account', { method: 'PATCH', body: JSON.stringify({ name, theme: t }) });
    onUserUpdate(res.user);
  }

  async function changePw(e: React.FormEvent) {
    e.preventDefault();
    await api('/api/auth/password', { method: 'POST', body: JSON.stringify(pw) });
    setPw({ current_password: '', new_password: '' });
    setNotice('Password updated.');
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    onUserUpdate(null);
  }

  async function revoke(id: string) {
    await api(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    loadSessions();
  }

  return (
    <AppShell
      user={user}
      title="Account & preferences"
      subtitle="Manage profile, theme mode, password, and active browser sessions"
      actions={<Button variant="danger-soft" size="sm" onClick={logout}><LogOut className="w-3.5 h-3.5" /> Sign out</Button>}
    >
      {notice && <div className="mb-4 rounded-lg bg-ok-bg text-ok px-3.5 py-2 text-xs font-semibold">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-w-4xl">
        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">Profile &amp; appearance</h2>
          <form onSubmit={saveProfile} className="flex flex-col gap-3">
            <Input label="Display name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="Email" value={user.email} disabled />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Dashboard theme</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: 'light', label: 'Light', icon: Sun },
                  { key: 'dark', label: 'Dark', icon: Moon },
                  { key: 'system', label: 'System', icon: Monitor },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => pickTheme(t.key)}
                      className={`h-10 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        theme === t.key ? 'bg-accent-soft text-accent-text border-accent-border' : 'bg-surface border-border text-fg-secondary hover:bg-subtle'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Button type="submit" variant="primary" className="self-start">Save profile</Button>
          </form>
        </Panel>

        <Panel className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-fg">Change password</h2>
          <form onSubmit={changePw} className="flex flex-col gap-3">
            <Input label="Current password" type="password" required value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />
            <Input label="New password (8+ chars)" type="password" required minLength={8} value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />
            <Button type="submit" variant="secondary" className="self-start">Update password</Button>
          </form>
        </Panel>

        <Panel className="lg:col-span-2 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border-subtle text-sm font-semibold text-fg">Active sessions</div>
          <div className="divide-y divide-border-subtle">
            {sessions.map((s) => (
              <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-fg flex items-center gap-2">
                    <span className="truncate">{s.user_agent || 'Browser session'}</span>
                    {s.current && <Badge tone="ok">Current</Badge>}
                  </div>
                  <div className="text-fg-muted">{s.ip_address} · Last active {relTime(s.last_seen_at)}</div>
                </div>
                {!s.current && <Button variant="danger-soft" size="sm" onClick={() => revoke(s.id)}>Revoke</Button>}
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
}
