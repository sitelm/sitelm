import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, Send, UserCheck } from 'lucide-react';
import { api, relTime } from '../lib/api';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, CitationPill, EmptyState, StatusPill } from '../components/ui';

export function InboxPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [filter, setFilter] = useState<'escalated' | 'all' | 'resolved'>('all');
  const [convs, setConvs] = useState<any[]>([]);
  const [activeId, setActiveId] = useState('');
  const [activeConv, setActiveConv] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState('');

  const loadList = () =>
    api<{ conversations: any[] }>(`/api/bots/${id}/conversations${filter === 'all' ? '' : `?status=${filter}`}`)
      .then((d) => {
        const list = d.conversations || [];
        setConvs(list);
        if (!activeId && list.length > 0) {
          const best = list.find((c) => c.status === 'escalated' && c.preview) || list.find((c) => c.preview) || list[0];
          setActiveId(best.id);
        }
      });

  const loadThread = (cid: string) => {
    if (!cid) return;
    api(`/api/bots/${id}/conversations/${cid}`).then((d) => {
      setActiveConv(d.conversation);
      setMessages(d.messages || []);
    });
  };

  useEffect(() => { loadList(); }, [id, filter]);
  useEffect(() => { if (activeId) loadThread(activeId); }, [id, activeId]);

  useEffect(() => {
    const es = new EventSource(`/api/bots/${id}/inbox/stream`);
    es.onmessage = () => {
      loadList();
      if (activeId) loadThread(activeId);
    };
    return () => es.close();
  }, [id, activeId]);

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!reply.trim() || !activeId) return;
    await api(`/api/bots/${id}/conversations/${activeId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ content: reply }),
    });
    setReply('');
    loadThread(activeId);
  }

  const escCount = convs.filter((c) => c.status === 'escalated').length;

  return (
    <AppShell
      user={user}
      botId={id}
      title="Live inbox"
      subtitle="Monitor conversations in real time and take over seamlessly when a visitor needs a human."
      fullBleed
      actions={escCount > 0 ? <Badge tone="danger"><AlertTriangle className="w-3 h-3" /> {escCount} escalated</Badge> : undefined}
    >
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[290px_1fr_270px] min-h-[calc(100vh-88px)]">
        {/* Left thread list */}
        <div className="bg-surface border-r border-border-subtle flex flex-col">
          <div className="p-3 border-b border-border-subtle flex gap-1">
            {([['escalated', 'Escalated'], ['all', 'All active'], ['resolved', 'Resolved']] as const).map(([k, lbl]) => (
              <Button key={k} variant={filter === k ? 'secondary' : 'ghost'} size="sm" onClick={() => setFilter(k)}>{lbl}</Button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
            {convs.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveId(c.id)}
                className={`w-full text-left p-3.5 flex flex-col gap-1.5 cursor-pointer transition-colors ${
                  c.id === activeId ? 'bg-accent-soft' : 'hover:bg-canvas/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-fg truncate">{c.visitor_name || 'Visitor'}</span>
                  <span className="text-[11px] text-fg-muted shrink-0">{relTime(c.last_message_at)}</span>
                </div>
                <p className="text-xs text-fg-secondary line-clamp-2">{c.preview || 'No messages yet'}</p>
                <div className="self-start">
                  <StatusPill
                    label={c.mode === 'human' ? 'Human active' : c.status === 'escalated' ? 'Escalated' : c.status === 'resolved' ? 'Resolved' : 'AI handling'}
                    tone={c.mode === 'human' ? 'accent' : c.status === 'escalated' ? 'danger' : c.status === 'resolved' ? 'neutral' : 'ok'}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Center thread */}
        <div className="bg-canvas flex flex-col min-h-0">
          {!activeConv ? (
            <div className="p-8 flex-1 flex items-center justify-center">
              <EmptyState icon={<CheckCircle2 className="w-6 h-6" />} tag="Inbox all caught up" title="Select a conversation" description="All active visitor chats are answered with high confidence. New escalations will stream here live." />
            </div>
          ) : (
            <>
              <div className="bg-surface border-b border-border-subtle px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-fg">{activeConv.visitor_name || 'Visitor'} {activeConv.visitor_email && `(${activeConv.visitor_email})`}</div>
                  <div className="text-xs text-fg-muted">{activeConv.channel} session on {activeConv.page_url || '/'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={async () => { await api(`/api/bots/${id}/conversations/${activeConv.id}/resolve`, { method: 'POST' }); loadList(); loadThread(activeConv.id); }}>
                    <Check className="w-3.5 h-3.5" /> Resolve
                  </Button>
                  <Button variant="primary" size="sm" onClick={async () => { await api(`/api/bots/${id}/conversations/${activeConv.id}/takeover`, { method: 'POST' }); loadThread(activeConv.id); }}>
                    <UserCheck className="w-3.5 h-3.5" /> {activeConv.mode === 'human' ? 'Human active' : 'Take over'}
                  </Button>
                </div>
              </div>
              {activeConv.escalation_reason && activeConv.status === 'escalated' && (
                <div className="bg-warn-bg text-warn px-5 py-2.5 text-xs font-medium flex items-center gap-2 border-b border-border-subtle">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{activeConv.escalation_reason}</span>
                </div>
              )}
              <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3.5">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[560px] rounded-[10px] px-4 py-3 border flex flex-col gap-1.5 ${
                      m.role === 'assistant'
                        ? 'bg-accent-soft border-accent-border'
                        : m.role === 'agent'
                        ? 'bg-ok-bg border-ok/40 self-end'
                        : 'bg-surface border-border'
                    }`}
                  >
                    <span className={`text-[11px] font-semibold ${m.role === 'assistant' ? 'text-accent-text' : m.role === 'agent' ? 'text-ok' : 'text-fg-secondary'}`}>
                      {m.role === 'assistant' ? 'AI Assistant' : m.role === 'agent' ? 'Support Agent' : activeConv.visitor_name || 'Visitor'}
                    </span>
                    <p className="text-[13px] text-fg leading-relaxed whitespace-pre-wrap">{m.content}</p>
                    {m.citations?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {m.citations.map((c: any) => <CitationPill key={c.number} {...c} />)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <form onSubmit={sendReply} className="bg-surface border-t border-border-subtle px-5 py-3 flex items-center gap-2.5">
                <input
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Write a reply as a human agent (pauses AI automatically)..."
                  className="flex-1 h-10 rounded-lg border border-border bg-canvas px-3 text-[13px] text-fg placeholder:text-fg-muted"
                />
                <Button type="submit" variant="primary"><Send className="w-3.5 h-3.5" /> Send reply</Button>
              </form>
            </>
          )}
        </div>

        {/* Right visitor inspector */}
        <div className="hidden lg:flex flex-col gap-4 bg-surface border-l border-border-subtle p-5">
          <h2 className="text-sm font-semibold text-fg">Visitor details</h2>
          {activeConv ? (
            <div className="flex flex-col gap-3 text-xs">
              <div><div className="text-fg-muted">Email</div><div className="text-fg font-medium mt-0.5">{activeConv.visitor_email || 'Anonymous'}</div></div>
              <div><div className="text-fg-muted">Current page</div><div className="text-accent-text font-medium mt-0.5 break-all">{activeConv.page_url || '/'}</div></div>
              <div><div className="text-fg-muted">Channel</div><div className="text-fg mt-0.5 capitalize">{activeConv.channel}</div></div>
              <div><div className="text-fg-muted">AI confidence</div><div className="text-ok font-semibold mt-0.5 tnum">{(activeConv.last_confidence ?? 0).toFixed(2)}</div></div>
            </div>
          ) : (
            <div className="text-xs text-fg-muted">No active visitor selected.</div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
