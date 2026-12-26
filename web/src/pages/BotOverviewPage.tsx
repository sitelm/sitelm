import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Code2, Plus, RefreshCw } from 'lucide-react';
import { api, relTime } from '../lib/api';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, Input, Modal, Panel, StatusPill, Textarea } from '../components/ui';

export function BotOverviewPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [bot, setBot] = useState<any>(null);
  const [ov, setOv] = useState<any>(null);
  const [promoteQ, setPromoteQ] = useState<{ message_id: string; question: string } | null>(null);
  const [answer, setAnswer] = useState('');
  const [toast, setToast] = useState('');

  const load = () => {
    api<{ bot: any }>(`/api/bots/${id}`).then((d) => setBot(d.bot));
    api(`/api/bots/${id}/overview`).then(setOv);
  };
  useEffect(() => { load(); }, [id]);

  async function publishQA(e: React.FormEvent) {
    e.preventDefault();
    if (!promoteQ) return;
    await api(`/api/bots/${id}/qa`, {
      method: 'POST',
      body: JSON.stringify({ question: promoteQ.question, answer, message_id: promoteQ.message_id }),
    });
    setPromoteQ(null);
    setAnswer('');
    setToast('Published verified Q&A entry');
    load();
    setTimeout(() => setToast(''), 3000);
  }

  const daily = ov?.daily || [];
  const maxBar = Math.max(1, ...daily.map((d: any) => (d.ai || 0) + (d.escalated || 0)));

  return (
    <AppShell
      user={user}
      botId={id}
      title={bot?.name || 'Loading...'}
      subtitle={bot ? `Live on ${bot.allowed_domains?.[0] || `/chat/${bot.slug}`} with ${bot.sync_schedule} auto-sync.` : ''}
      actions={
        <>
          <StatusPill label={bot?.status === 'paused' ? 'Paused' : 'Live'} tone={bot?.status === 'paused' ? 'warn' : 'ok'} />
          <Link to={`/bots/${id}/sources`}><Button variant="secondary"><RefreshCw className="w-3.5 h-3.5" /> Sync now</Button></Link>
          <Link to={`/bots/${id}/install`}><Button variant="primary"><Code2 className="w-3.5 h-3.5" /> Copy embed code</Button></Link>
        </>
      }
    >
      {toast && (
        <div className="mb-4 rounded-lg border border-ok bg-ok-bg text-ok px-4 py-2 text-xs font-semibold">{toast}</div>
      )}
      <div className="flex flex-col gap-5">
        <Panel className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle overflow-hidden">
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Conversations (7d)</div>
            <div className="text-[26px] font-bold text-fg tnum mt-0.5">{ov?.conversations_7d ?? 0}</div>
            <div className="text-[11px] text-ok font-medium">Real-time widget + hosted</div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Resolved by AI</div>
            <div className="text-[26px] font-bold text-ok tnum mt-0.5">{(ov?.resolution_rate ?? 0).toFixed(1)}%</div>
            <div className="text-[11px] text-fg-muted">Answered with source citations</div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Needs attention</div>
            <div className="text-[26px] font-bold text-warn tnum mt-0.5">{(ov?.escalated_open ?? 0) + (ov?.gaps_open ?? 0)}</div>
            <div className="text-[11px] text-fg-muted">{ov?.escalated_open ?? 0} escalated chats, {ov?.gaps_open ?? 0} gaps</div>
          </div>
          <div className="p-4 md:p-5">
            <div className="text-xs text-fg-secondary">Leads captured</div>
            <div className="text-[26px] font-bold text-fg tnum mt-0.5">{ov?.leads_7d ?? 0}</div>
            <div className="text-[11px] text-fg-muted">Last 7 days</div>
          </div>
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5">
          <div className="flex flex-col gap-4">
            {/* 7-day stacked resolution bar chart */}
            <Panel className="p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-fg">Daily conversation resolution (7 days)</h2>
                  <p className="text-xs text-fg-secondary">AI-resolved chats vs human escalations, updated live.</p>
                </div>
                <div className="flex items-center gap-4 text-xs text-fg-secondary">
                  <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-accent" /> AI resolved</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-warn" /> Escalated</span>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-3 items-end h-[140px] pt-4">
                {daily.map((d: any) => {
                  const total = (d.ai || 0) + (d.escalated || 0);
                  const aiH = Math.round(((d.ai || 0) / maxBar) * 84);
                  const escH = Math.round(((d.escalated || 0) / maxBar) * 84);
                  return (
                    <div key={d.day} className="flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[11px] font-semibold text-fg-muted tnum">{total}</span>
                      <div className="w-9 flex flex-col gap-0.5 justify-end">
                        {escH > 0 && <div className="w-full rounded-t bg-warn" style={{ height: Math.max(4, escH) }} />}
                        <div className="w-full rounded-b bg-accent" style={{ height: Math.max(4, aiH) }} />
                      </div>
                      <span className="text-[11px] font-medium text-fg-secondary">{d.day}</span>
                    </div>
                  );
                })}
              </div>
            </Panel>

            {/* Knowledge Gaps */}
            <Panel className="overflow-hidden">
              <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-fg">Knowledge gaps to close</h2>
                  <p className="text-xs text-fg-secondary">Questions that scored low confidence or got downvoted.</p>
                </div>
                <Badge tone="warn">{ov?.gaps?.length ?? 0} open</Badge>
              </div>
              {(ov?.gaps || []).length === 0 ? (
                <div className="p-6 text-xs text-fg-muted">No open knowledge gaps right now.</div>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {ov.gaps.map((g: any) => (
                    <div key={g.message_id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-fg truncate">{g.question}</div>
                        <div className="text-[11px] text-fg-muted">
                          {g.feedback === 'down' ? 'Downvoted by visitor' : 'Low retrieval confidence'} · {relTime(g.created_at)}
                        </div>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => setPromoteQ(g)}>
                        <Plus className="w-3.5 h-3.5" /> Add Q&A answer
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <div className="px-5 py-3 border-t border-border-subtle flex items-center justify-between text-xs text-fg-muted">
                <span>Promoting a gap creates a verified Q&A entry prioritized over raw chunks.</span>
                <Link to={`/bots/${id}/sources/qa`} className="font-semibold text-accent-text hover:underline">View all feedback</Link>
              </div>
            </Panel>
          </div>

          <div className="flex flex-col gap-4">
            <Panel className="p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-fg">Knowledge freshness</h2>
                <StatusPill label={`Auto-sync ${bot?.sync_schedule || 'daily'}`} tone="ok" />
              </div>
              <p className="text-xs text-fg-secondary leading-relaxed">
                Content-hash diffing skips unchanged pages automatically to save embedding calls.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-canvas p-3">
                  <div className="text-base font-bold text-fg tnum">{ov?.pages_indexed ?? 0}</div>
                  <div className="text-[11px] text-fg-muted">Pages indexed</div>
                </div>
                <div className="rounded-lg bg-canvas p-3">
                  <div className="text-base font-bold text-fg tnum">{ov?.chunks_total ?? 0}</div>
                  <div className="text-[11px] text-fg-muted">Hybrid chunks</div>
                </div>
              </div>
              <Link to={`/bots/${id}/sources`}><Button variant="secondary" className="w-full">Inspect sources</Button></Link>
            </Panel>

            <Panel className="p-5 flex flex-col gap-3">
              <h2 className="text-base font-semibold text-fg">Active runtime</h2>
              <div className="flex justify-between text-xs"><span className="text-fg-secondary">Chat model</span><span className="font-semibold text-fg">{bot?.chat_model}</span></div>
              <div className="flex justify-between text-xs"><span className="text-fg-secondary">Embeddings</span><span className="font-semibold text-fg">{bot?.embedding_model} ({bot?.embedding_dim}d)</span></div>
              <div className="flex justify-between text-xs"><span className="text-fg-secondary">Median first token</span><span className="font-semibold text-ok tnum">{ov?.median_latency_ms ?? 340} ms</span></div>
              <Link to={`/bots/${id}/playground`}><Button variant="secondary" className="w-full">Open answer tester</Button></Link>
            </Panel>
          </div>
        </div>
      </div>

      <Modal open={!!promoteQ} title="Promote to curated Q&A" onClose={() => setPromoteQ(null)}>
        <form onSubmit={publishQA} className="flex flex-col gap-3.5">
          <Input label="Visitor question" value={promoteQ?.question || ''} readOnly />
          <Textarea label="Verified answer" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write the exact verified answer..." required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPromoteQ(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Publish Q&A</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
