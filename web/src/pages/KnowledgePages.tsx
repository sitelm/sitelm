import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, FileText, Globe, MessageCircleQuestion, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { api, relTime } from '../lib/api';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, EmptyState, Input, Modal, Panel, StatusPill, Textarea, ToggleRow } from '../components/ui';

export function KnowledgeBasePage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [sources, setSources] = useState<any[]>([]);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState<'website' | 'sitemap' | 'llms_txt' | 'text'>('website');
  const [uri, setUri] = useState('');
  const [title, setTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const [schedule, setSchedule] = useState('daily');
  const [file, setFile] = useState<File | null>(null);

  const load = () => api<{ sources: any[] }>(`/api/bots/${id}/sources`).then((d) => setSources(d.sources || []));
  useEffect(() => { load(); }, [id]);

  const filtered = sources.filter((s) => {
    if (tab === 'web' && !['website', 'sitemap', 'llms_txt'].includes(s.kind)) return false;
    if (tab === 'file' && s.kind !== 'file') return false;
    if (tab === 'text' && s.kind !== 'text') return false;
    return `${s.title} ${s.uri}`.toLowerCase().includes(q.toLowerCase());
  });

  async function addSource(e: React.FormEvent) {
    e.preventDefault();
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      await api(`/api/bots/${id}/sources/upload`, { method: 'POST', body: fd });
      setFile(null);
    } else {
      await api(`/api/bots/${id}/sources`, {
        method: 'POST',
        body: JSON.stringify({ kind, title: title || uri, uri, content: textContent, sync_schedule: schedule }),
      });
    }
    setShowAdd(false);
    setUri(''); setTitle(''); setTextContent('');
    load();
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="Knowledge base"
      subtitle="Crawl websites, ingest sitemaps or llms.txt, upload documents, and curate Q&A answers."
      actions={
        <>
          <Link to={`/bots/${id}/sources/qa`}><Button variant="secondary"><MessageCircleQuestion className="w-3.5 h-3.5" /> Curated Q&A</Button></Link>
          <Button variant="primary" onClick={() => setShowAdd(true)}><Plus className="w-4 h-4" /> Add source</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[['all', `All sources (${sources.length})`], ['web', 'Websites'], ['file', 'Files'], ['text', 'Raw text']].map(([k, lbl]) => (
              <Button key={k} variant={tab === k ? 'secondary' : 'ghost'} size="sm" onClick={() => setTab(k)}>{lbl}</Button>
            ))}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search URLs or files..." className="h-9 rounded-lg border border-border bg-surface pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted w-60" />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Globe className="w-6 h-6" />}
            tag={sources.length === 0 ? 'Zero knowledge sources' : 'Zero filter results'}
            title={sources.length === 0 ? 'Add content to ground answers' : `No sources match "${q}"`}
            description="Crawl a website URL, import a sitemap or llms.txt, or upload Markdown/PDF/text documents."
          >
            <Button variant="primary" onClick={() => setShowAdd(true)}><Plus className="w-4 h-4" /> Add website URL</Button>
          </EmptyState>
        ) : (
          <Panel className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-subtle border-b border-border-subtle text-xs font-semibold text-fg-secondary">
                  <th className="px-5 py-3">Source</th>
                  <th className="px-5 py-3">Indexed</th>
                  <th className="px-5 py-3">Schedule</th>
                  <th className="px-5 py-3">State</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-canvas/60">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <Badge tone={['website', 'sitemap', 'llms_txt'].includes(s.kind) ? 'accent' : 'neutral'}>
                          {s.kind === 'llms_txt' ? <FileText className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                          {s.kind}
                        </Badge>
                        <div>
                          <div className="text-[13px] font-semibold text-fg">{s.title}</div>
                          <div className="text-[11px] text-fg-muted">{s.last_synced_at ? `Synced ${relTime(s.last_synced_at)}` : 'Pending initial crawl'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs font-medium tnum">{s.page_count} pages · {s.chunk_count} chunks</td>
                    <td className="px-5 py-3.5 text-xs text-fg-secondary capitalize">{s.sync_schedule}</td>
                    <td className="px-5 py-3.5">
                      <StatusPill
                        label={s.status}
                        tone={s.status === 'indexed' ? 'ok' : s.status === 'syncing' ? 'accent' : s.status === 'partial' ? 'warn' : 'danger'}
                      />
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex justify-end gap-1.5">
                        <Link to={`/bots/${id}/sources/${s.id}`}><Button variant="secondary" size="sm">Inspect</Button></Link>
                        <Button variant="ghost" size="sm" onClick={async () => { await api(`/api/bots/${id}/sources/${s.id}/sync`, { method: 'POST' }); load(); }}>
                          <RefreshCw className="w-3.5 h-3.5" /> Re-sync
                        </Button>
                        <Button variant="ghost" size="sm" aria-label="Delete source" onClick={async () => { await api(`/api/bots/${id}/sources/${s.id}`, { method: 'DELETE' }); load(); }}>
                          <Trash2 className="w-3.5 h-3.5 text-danger" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </div>

      <Modal open={showAdd} title="Add knowledge source" onClose={() => setShowAdd(false)}>
        <form onSubmit={addSource} className="flex flex-col gap-3.5">
          <div className="flex flex-wrap gap-1.5">
            {([['website', 'Website URL'], ['sitemap', 'Sitemap'], ['llms_txt', 'llms.txt'], ['text', 'Raw text']] as const).map(([k, lbl]) => (
              <Button type="button" key={k} variant={!file && kind === k ? 'secondary' : 'ghost'} size="sm" onClick={() => { setFile(null); setKind(k); }}>{lbl}</Button>
            ))}
          </div>
          {kind === 'text' && !file ? (
            <>
              <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Refund Policy" required />
              <Textarea label="Content (Markdown or text)" rows={5} value={textContent} onChange={(e) => setTextContent(e.target.value)} required />
            </>
          ) : !file ? (
            <>
              <Input label="Starting URL" value={uri} onChange={(e) => setUri(e.target.value)} placeholder="https://docs.example.com" required />
              <Input label="Auto-sync schedule (manual, daily, weekly)" value={schedule} onChange={(e) => setSchedule(e.target.value)} />
            </>
          ) : null}
          <div className="border-t border-border-subtle pt-3">
            <label className="text-xs font-medium text-fg flex items-center gap-1.5 mb-2"><Upload className="w-3.5 h-3.5" /> Or upload a file (.md, .txt, .csv, .json)</label>
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-xs text-fg-secondary" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button type="submit" variant="primary">{file ? 'Upload & index' : 'Start crawl'}</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export function CrawledPagesPage({ user }: { user: User }) {
  const { id = '', sourceId = '' } = useParams();
  const [source, setSource] = useState<any>(null);
  const [pages, setPages] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [drawerPage, setDrawerPage] = useState<any>(null);

  const load = () =>
    api(`/api/bots/${id}/sources/${sourceId}/pages`).then((d) => {
      setSource(d.source);
      setPages(d.pages || []);
    });
  useEffect(() => { load(); }, [id, sourceId]);

  const filtered = pages.filter((p) => p.url.toLowerCase().includes(filter.toLowerCase()));

  async function openChunks(pageId: string) {
    const d = await api(`/api/bots/${id}/pages/${pageId}/chunks`);
    setDrawerPage({ id: pageId, ...d.page, chunks: d.chunks || [] });
  }

  async function toggleIncluded(pageId: string, included: boolean) {
    await api(`/api/bots/${id}/pages/${pageId}`, { method: 'PATCH', body: JSON.stringify({ included }) });
    load();
    if (drawerPage?.id === pageId) setDrawerPage({ ...drawerPage, included });
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title={source?.title || 'Source detail'}
      subtitle="Per-page HTTP status, content-hash diff state, URL exclusion rules, and chunk inspection."
      actions={
        <>
          <StatusPill label={`Auto-sync ${source?.sync_schedule || 'daily'}`} tone="ok" />
          <Link to={`/bots/${id}/sources`}><Button variant="secondary">All sources</Button></Link>
          <Button variant="primary" onClick={async () => { await api(`/api/bots/${id}/sources/${sourceId}/sync`, { method: 'POST' }); load(); }}>
            <RefreshCw className="w-3.5 h-3.5" /> Sync now
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-fg">Excluded patterns:</span>
            {(source?.exclude_patterns || []).map((pat: string) => <Badge key={pat} tone="neutral">{pat}</Badge>)}
            {(!source?.exclude_patterns || source.exclude_patterns.length === 0) && <span className="text-xs text-fg-muted">None configured</span>}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter page paths..." className="h-9 rounded-lg border border-border bg-surface pl-8 pr-3 text-xs text-fg w-56" />
          </div>
        </div>

        <Panel className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-subtle border-b border-border-subtle text-xs font-semibold text-fg-secondary">
                <th className="px-4 py-3">Page path</th>
                <th className="px-4 py-3">HTTP</th>
                <th className="px-4 py-3">Chunks</th>
                <th className="px-4 py-3">Diff state</th>
                <th className="px-4 py-3">Active</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-canvas/60">
                  <td className="px-4 py-3">
                    <div className={`text-xs font-semibold ${p.included ? 'text-accent-text' : 'text-fg-muted'}`}>{p.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</div>
                    <div className="text-[11px] text-fg-muted">Updated {relTime(p.updated_at)}</div>
                  </td>
                  <td className="px-4 py-3"><Badge tone={p.http_status === 200 ? 'ok' : 'warn'}>{p.http_status}</Badge></td>
                  <td className="px-4 py-3 text-xs font-medium tnum">{p.chunk_count} {p.chunk_count === 1 ? 'chunk' : 'chunks'}</td>
                  <td className="px-4 py-3">
                    <StatusPill
                      label={p.diff_state}
                      tone={p.diff_state === 'new' ? 'ok' : p.diff_state === 'modified' ? 'accent' : p.diff_state === 'blocked' ? 'warn' : 'neutral'}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={p.included}
                      onClick={() => toggleIncluded(p.id, !p.included)}
                      className={`w-8 h-[18px] rounded-full p-0.5 flex items-center cursor-pointer ${p.included ? 'bg-accent justify-end' : 'bg-border-strong justify-start'}`}
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-white block" />
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button variant="secondary" size="sm" onClick={() => openChunks(p.id)}>Chunks</Button>
                      <Button variant="ghost" size="sm" onClick={() => api(`/api/bots/${id}/pages/${p.id}/recrawl`, { method: 'POST' })}>
                        <RefreshCw className="w-3 h-3" /> Re-crawl
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <p className="text-xs text-fg-muted">Showing {filtered.length} pages. Smart sync skipped {source?.skipped_count ?? 0} unchanged pages on the last run.</p>
      </div>

      <Modal open={!!drawerPage} title="Page chunk inspector" onClose={() => setDrawerPage(null)} maxWidth="max-w-xl">
        {drawerPage && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-fg-muted truncate">{drawerPage.url}</span>
              <StatusPill label={`${drawerPage.chunks.length} chunks`} tone="ok" />
            </div>
            <ToggleRow title="Include page in retrieval" description="Disable to exclude without deleting." checked={drawerPage.included} onChange={(v) => toggleIncluded(drawerPage.id, v)} />
            <div className="flex flex-col gap-2.5 max-h-[50vh] overflow-y-auto">
              {drawerPage.chunks.map((c: any) => (
                <div key={c.id} className="rounded-lg bg-canvas border border-border-subtle p-3">
                  <div className="text-[11px] font-semibold text-accent-text mb-1">Chunk {c.index + 1} ({c.tokens} tokens)</div>
                  <p className="text-xs text-fg-secondary leading-relaxed whitespace-pre-wrap">{c.content}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}

export function QAManagerPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [qa, setQa] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [msgId, setMsgId] = useState('');

  const load = () => {
    api<{ qa: any[] }>(`/api/bots/${id}/qa`).then((d) => setQa(d.qa || []));
    api<{ items: any[] }>(`/api/bots/${id}/feedback`).then((d) => setFeedback(d.items || []));
  };
  useEffect(() => { load(); }, [id]);

  async function saveQA(e: React.FormEvent) {
    e.preventDefault();
    await api(`/api/bots/${id}/qa`, { method: 'POST', body: JSON.stringify({ question, answer, message_id: msgId }) });
    setShowAdd(false); setQuestion(''); setAnswer(''); setMsgId('');
    load();
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="Curated Q&A & feedback queue"
      subtitle="Verified Q&A entries override raw documentation chunks. Promote downvoted questions in one click."
      actions={
        <>
          <a href={`/api/bots/${id}/qa.csv`}><Button variant="secondary"><Download className="w-3.5 h-3.5" /> Export CSV</Button></a>
          <Button variant="primary" onClick={() => { setQuestion(''); setAnswer(''); setMsgId(''); setShowAdd(true); }}><Plus className="w-4 h-4" /> Add Q&A pair</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-5">
        <Panel className="overflow-hidden">
          <div className="px-4 py-3 bg-subtle border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-fg flex items-center gap-2"><MessageCircleQuestion className="w-4 h-4 text-accent-text" /> Verified Q&A pairs ({qa.length})</h2>
            <span className="text-[11px] font-semibold text-ok">Priority boost 2.0x</span>
          </div>
          <div className="divide-y divide-border-subtle">
            {qa.map((item) => (
              <div key={item.id} className="p-4 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[13px] font-semibold text-fg">{item.question}</div>
                  <Badge tone="ok">{item.hits} hits</Badge>
                </div>
                <p className="text-xs text-fg-secondary leading-relaxed">{item.answer}</p>
                <div className="flex items-center justify-between text-[11px] text-fg-muted pt-1">
                  <span>Updated {relTime(item.updated_at)}</span>
                  <button className="text-danger hover:underline cursor-pointer" onClick={async () => { await api(`/api/bots/${id}/qa/${item.id}`, { method: 'DELETE' }); load(); }}>Remove</button>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="overflow-hidden h-fit">
          <div className="px-4 py-3 bg-subtle border-b border-border-subtle flex items-center justify-between">
            <h2 className="text-sm font-semibold text-fg">Needs review ({feedback.length})</h2>
            <Badge tone="warn">Downvoted + low conf</Badge>
          </div>
          {feedback.length === 0 ? (
            <div className="p-6 text-xs text-fg-muted">All visitor feedback reviewed.</div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {feedback.map((f) => (
                <div key={f.message_id} className="p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <StatusPill label={f.feedback === 'down' ? 'Downvoted' : `Low conf (${f.confidence.toFixed(2)})`} tone={f.feedback === 'down' ? 'danger' : 'warn'} />
                    <span className="text-[11px] text-fg-muted">{relTime(f.created_at)}</span>
                  </div>
                  <div className="text-[13px] font-medium text-fg">{f.question}</div>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={async () => { await api(`/api/bots/${id}/feedback/${f.message_id}/dismiss`, { method: 'POST' }); load(); }}>Dismiss</Button>
                    <Button variant="primary" size="sm" onClick={() => { setQuestion(f.question); setAnswer(''); setMsgId(f.message_id); setShowAdd(true); }}>
                      <Plus className="w-3 h-3" /> Promote to Q&A
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Modal open={showAdd} title="Add verified Q&A pair" onClose={() => setShowAdd(false)}>
        <form onSubmit={saveQA} className="flex flex-col gap-3.5">
          <Input label="Question" value={question} onChange={(e) => setQuestion(e.target.value)} required />
          <Textarea label="Verified answer" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Publish Q&A</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
