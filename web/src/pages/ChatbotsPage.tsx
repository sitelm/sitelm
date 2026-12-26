import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bot, Plus, Search } from 'lucide-react';
import { api, relTime } from '../lib/api';
import { useCapabilities } from '../lib/capabilities';
import { AppShell, User } from '../components/AppShell';
import { Button, EmptyState, Input, Modal, Panel, StatusPill } from '../components/ui';

export function ChatbotsPage({ user }: { user: User }) {
  const nav = useNavigate();
  const capabilities = useCapabilities();
  const [bots, setBots] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [model, setModel] = useState('gpt-4.1-mini');
  const [loading, setLoading] = useState(true);

  const load = () =>
    api<{ bots: any[] }>('/api/bots')
      .then((d) => setBots(d.bots || []))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const filtered = bots.filter((b) =>
    `${b.name} ${b.slug} ${(b.allowed_domains || []).join(' ')}`.toLowerCase().includes(filter.toLowerCase()),
  );

  const totalPages = bots.reduce((a, b) => a + (b.pages || 0), 0);
  const totalEsc = bots.reduce((a, b) => a + (b.escalated || 0), 0);
  const totalConvs = bots.reduce((a, b) => a + (b.conversations_7d || 0), 0);
  const resolutionRate =
    totalConvs > 0
      ? `${Math.max(0, Math.round(((totalConvs - totalEsc) / totalConvs) * 1000) / 10)}%`
      : null;

  async function createBot(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<{ id: string }>('/api/bots', {
      method: 'POST',
      body: JSON.stringify({ name, slug, chat_model: model }),
    });
    setShowCreate(false);
    setName('');
    setSlug('');
    nav(`/bots/${res.id}`);
  }

  return (
    <AppShell
      user={user}
      title="Chatbots"
      subtitle={
        capabilities.edition === 'cloud'
          ? 'Manage your hosted AI support agents, website syncs, and chat widgets.'
          : 'Manage self-hosted assistants, website syncs, and chat widgets.'
      }
      actions={
        <>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter chatbots..."
              className="h-9 rounded-lg border border-border bg-canvas pl-8 pr-3 text-[13px] text-fg placeholder:text-fg-muted w-48"
            />
          </div>
          <Button variant="primary" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4" /> Create chatbot
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Panel className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle overflow-hidden">
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Active chatbots</div>
            <div className="text-2xl font-bold text-fg tnum mt-1">{bots.filter((b) => b.status === 'active').length}</div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Indexed pages</div>
            <div className="text-2xl font-bold text-fg tnum mt-1">{totalPages}</div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Weekly resolution rate</div>
            <div className={`text-2xl font-bold tnum mt-1 ${resolutionRate ? 'text-ok' : 'text-fg-muted'}`}>
              {resolutionRate ?? '—'}
            </div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Escalated to humans</div>
            <div className="text-2xl font-bold text-warn tnum mt-1">{totalEsc} open</div>
          </div>
        </Panel>

        {loading ? (
          <Panel className="p-6 text-sm text-fg-muted">Loading chatbots...</Panel>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Bot className="w-6 h-6" />}
            tag={bots.length === 0 ? 'First-run workspace' : 'Zero filter results'}
            title={bots.length === 0 ? 'Create your first website chatbot' : `No chatbots match "${filter}"`}
            description="Crawl a docs URL, upload PDFs, and embed a cited chat widget on your site in under three minutes."
          >
            {bots.length === 0 ? (
              <Button variant="primary" onClick={() => setShowCreate(true)}><Plus className="w-4 h-4" /> Create chatbot</Button>
            ) : (
              <Button variant="secondary" onClick={() => setFilter('')}>Clear filter</Button>
            )}
          </EmptyState>
        ) : (
          <Panel className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-subtle border-b border-border-subtle text-xs font-semibold text-fg-secondary">
                  <th className="px-5 py-3">Chatbot</th>
                  <th className="px-5 py-3">Pages</th>
                  <th className="px-5 py-3">Chats (7d)</th>
                  <th className="px-5 py-3">Model & sync</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-5 py-4">
                      <Link to={`/bots/${b.id}`} className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-lg bg-accent-soft text-accent-text font-bold text-sm flex items-center justify-center shrink-0">
                          {b.name[0]}
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-fg">{b.name}</div>
                          <div className="text-xs text-fg-muted">{b.allowed_domains?.[0] || `/chat/${b.slug}`}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-5 py-4 text-[13px] font-semibold tnum">{b.pages}</td>
                    <td className="px-5 py-4 text-[13px] font-semibold tnum">{b.conversations_7d}</td>
                    <td className="px-5 py-4">
                      <div className="text-xs font-medium text-fg">{b.chat_model}</div>
                      <div className="text-[11px] text-fg-muted">Updated {relTime(b.updated_at)}</div>
                    </td>
                    <td className="px-5 py-4">
                      <StatusPill
                        label={b.status === 'paused' ? 'Paused' : b.chat_model?.includes('qwen') ? 'Local only' : 'Live'}
                        tone={b.status === 'paused' ? 'warn' : b.chat_model?.includes('qwen') ? 'accent' : 'ok'}
                      />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link to={`/bots/${b.id}`}><Button variant="secondary" size="sm">Open</Button></Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </div>

      <Modal open={showCreate} title="Create chatbot" onClose={() => setShowCreate(false)}>
        <form onSubmit={createBot} className="flex flex-col gap-3.5">
          <Input label="Chatbot name" value={name} onChange={(e) => { setName(e.target.value); if (!slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} placeholder="Developer API Support" required />
          <Input label="Public URL slug" value={slug} onChange={(e) => setSlug(e.target.value)} helper={`Hosted at /chat/${slug || 'your-slug'}`} required />
          <Input label="Default chat model" value={model} onChange={(e) => setModel(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary"><Plus className="w-4 h-4" /> Create chatbot</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
