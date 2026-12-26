import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bot, Copy, RefreshCw, Send, ThumbsDown, ThumbsUp, UserCheck } from 'lucide-react';
import { Button, CitationPill, EmptyState, Panel } from '../components/ui';

interface PublicBotConfig {
  id: string;
  name: string;
  slug: string;
  status: string;
  pages_indexed: number;
  appearance: {
    displayTitle: string;
    welcomeMessage: string;
    brandColor: string;
    starterPrompts: string[];
    showCitations: boolean;
    allowHumanHandoff: boolean;
    whiteLabel: boolean;
    theme: string;
  };
}

interface Msg {
  id?: string;
  role: 'user' | 'assistant' | 'agent';
  content: string;
  citations?: { number: number; title: string; url: string }[];
  feedback?: 'up' | 'down';
}

export function PublicChatPage() {
  const { slug = '' } = useParams();
  const [cfg, setCfg] = useState<PublicBotConfig | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [convId, setConvId] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [escalated, setEscalated] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/public/bots/${slug}/config`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setCfg)
      .catch(() => setNotFound(true));
  }, [slug]);

  useEffect(() => {
    if (!cfg?.appearance?.theme) return;
    const t = cfg.appearance.theme;
    const root = document.documentElement;
    const prevDark = root.classList.contains('dark');
    if (t === 'dark') root.classList.add('dark');
    else if (t === 'light') root.classList.remove('dark');
    else if (t === 'auto') {
      root.classList.toggle('dark', Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches));
    }
    return () => {
      root.classList.toggle('dark', prevDark);
    };
  }, [cfg?.appearance?.theme]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs]);

  if (notFound) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md">
          <EmptyState
            icon={<Bot className="w-6 h-6" />}
            tag={`Public route /chat/${slug}`}
            title="This chatbot is unavailable"
            description="The link may be misspelled or the workspace owner paused public access."
          >
            <Link to="/login"><Button variant="secondary">Go to workspace sign in</Button></Link>
          </EmptyState>
        </div>
      </div>
    );
  }

  if (!cfg) {
    return <div className="min-h-screen bg-canvas flex items-center justify-center text-sm text-fg-muted">Loading assistant...</div>;
  }

  const app = cfg.appearance;
  const brand = app.brandColor || '#1D4ED8';
  const paused = cfg.status === 'paused';

  async function ask(text?: string) {
    const q = (text ?? input).trim();
    if (!q || streaming || paused) return;
    setInput('');
    setStreaming(true);
    setMsgs((p) => [...p, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    try {
      const resp = await fetch(`/api/public/bots/${slug}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: convId, message: q, channel: 'hosted', page_url: location.href }),
      });
      const reader = resp.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let ev = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            const d = JSON.parse(line.slice(5).trim());
            if (ev === 'meta' && d.conversation_id) setConvId(d.conversation_id);
            else if (ev === 'citations') setMsgs((p) => p.map((m, i) => (i === p.length - 1 ? { ...m, citations: d.citations } : m)));
            else if (ev === 'delta') setMsgs((p) => p.map((m, i) => (i === p.length - 1 ? { ...m, content: m.content + d.content } : m)));
            else if (ev === 'done' && d.message_id) setMsgs((p) => p.map((m, i) => (i === p.length - 1 ? { ...m, id: d.message_id } : m)));
          }
        }
      }
    } finally {
      setStreaming(false);
    }
  }

  async function feedback(idx: number, id: string | undefined, fb: 'up' | 'down') {
    if (!id) return;
    setMsgs((p) => p.map((m, i) => (i === idx ? { ...m, feedback: fb } : m)));
    await fetch(`/api/public/bots/${slug}/messages/${id}/feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feedback: fb }),
    });
  }

  async function escalate() {
    if (!convId) return;
    await fetch(`/api/public/bots/${slug}/escalate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversation_id: convId }),
    });
    setEscalated(true);
  }

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <header className="bg-surface border-b border-border-subtle px-5 md:px-8 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg text-white font-bold text-sm flex items-center justify-center" style={{ backgroundColor: brand }}>
            {(app.displayTitle || cfg.name)[0].toUpperCase()}
          </div>
          <div>
            <div className="text-sm font-semibold text-fg">{app.displayTitle || cfg.name}</div>
            <div className="text-[11px] text-fg-muted">Grounded in {cfg.pages_indexed} documentation pages</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {app.allowHumanHandoff && (
            <Button variant="secondary" size="sm" onClick={escalate}>
              <UserCheck className="w-3.5 h-3.5" /> {escalated ? 'Support notified' : 'Talk to a person'}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => { setMsgs([]); setConvId(''); setEscalated(false); }}>
            <RefreshCw className="w-3.5 h-3.5" /> New conversation
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-8">
        <div className="max-w-[760px] mx-auto flex flex-col gap-4">
          {paused && (
            <div className="rounded-xl bg-warn-bg text-warn px-4 py-3 text-[13px] font-medium">
              This assistant is currently paused by its owner while documentation is updated.
            </div>
          )}
          <Panel className="p-5 flex flex-col gap-3 rounded-xl">
            <p className="text-sm font-medium text-fg">{app.welcomeMessage}</p>
            {app.starterPrompts?.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {app.starterPrompts.map((s) => (
                  <Button key={s} variant="secondary" size="sm" onClick={() => ask(s)}>{s}</Button>
                ))}
              </div>
            )}
          </Panel>

          {msgs.map((m, i) => (
            m.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <div className="text-white px-4 py-3 rounded-xl rounded-br-sm max-w-[78%] text-sm" style={{ backgroundColor: brand }}>
                  {m.content}
                </div>
              </div>
            ) : (
              <Panel key={i} className="p-5 rounded-xl rounded-bl-sm flex flex-col gap-3">
                <div className="text-sm text-fg leading-relaxed whitespace-pre-wrap">{m.content || 'Searching documentation...'}</div>
                {app.showCitations && m.citations && m.citations.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.citations.map((c) => <CitationPill key={c.number} {...c} />)}
                  </div>
                )}
                {m.id && (
                  <div className="flex items-center justify-between text-xs text-fg-muted pt-1">
                    <div className="flex items-center gap-3">
                      <button onClick={() => feedback(i, m.id, 'up')} className={`inline-flex items-center gap-1 cursor-pointer ${m.feedback === 'up' ? 'text-accent-text font-semibold' : ''}`}>
                        <ThumbsUp className="w-3.5 h-3.5" /> Helpful
                      </button>
                      <button onClick={() => feedback(i, m.id, 'down')} className={`inline-flex items-center gap-1 cursor-pointer ${m.feedback === 'down' ? 'text-danger font-semibold' : ''}`}>
                        <ThumbsDown className="w-3.5 h-3.5" /> Not helpful
                      </button>
                      <button onClick={() => navigator.clipboard?.writeText(m.content)} className="inline-flex items-center gap-1 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" /> Copy answer
                      </button>
                    </div>
                    {app.allowHumanHandoff && (
                      <button onClick={escalate} className="inline-flex items-center gap-1 text-accent-text font-semibold cursor-pointer">
                        <UserCheck className="w-3.5 h-3.5" /> Talk to a person
                      </button>
                    )}
                  </div>
                )}
              </Panel>
            )
          ))}
          <div ref={endRef} />
        </div>
      </div>

      <div className="px-4 pb-5 pt-2">
        <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="max-w-[760px] mx-auto bg-surface border border-border rounded-xl p-2.5 flex items-center gap-2">
          <input
            disabled={paused}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask a question about ${app.displayTitle || cfg.name}...`}
            className="flex-1 bg-transparent px-2 text-sm text-fg placeholder:text-fg-muted outline-none"
          />
          <Button type="submit" disabled={paused || streaming} variant="primary" style={{ backgroundColor: brand }}>
            <Send className="w-3.5 h-3.5" /> Send
          </Button>
        </form>
        {!app.whiteLabel && <p className="text-center text-[11px] text-fg-muted mt-2">Powered by SiteLM</p>}
      </div>
    </div>
  );
}
