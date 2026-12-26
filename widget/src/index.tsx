import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { WIDGET_CSS } from './styles';

interface Citation { number: number; title: string; url: string; }
interface Msg {
  id?: string;
  role: 'user' | 'assistant' | 'agent';
  content: string;
  citations?: Citation[];
  feedback?: 'up' | 'down';
  agentName?: string;
}
interface Appearance {
  displayTitle: string;
  welcomeMessage: string;
  brandColor: string;
  starterPrompts: string[];
  showCitations: boolean;
  allowHumanHandoff: boolean;
  whiteLabel: boolean;
  position: string;
  theme: string;
}
interface BotConfig {
  id: string;
  name: string;
  slug: string;
  status: string;
  pages_indexed: number;
  appearance: Appearance;
}

const DEFAULT_APP: Appearance = {
  displayTitle: 'Support Assistant',
  welcomeMessage: 'Ask anything about setup, billing, or APIs.',
  brandColor: '#1D4ED8',
  starterPrompts: [],
  showCitations: true,
  allowHumanHandoff: true,
  whiteLabel: true,
  position: 'bottom-right',
  theme: 'auto',
};

function WidgetApp(props: { apiBase: string; slug: string; inline?: boolean; defaultTheme?: string }) {
  const { apiBase, slug, inline = false, defaultTheme } = props;
  const [open, setOpen] = useState(inline);
  const [cfg, setCfg] = useState<BotConfig | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [convId, setConvId] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [humanMode, setHumanMode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showLead, setShowLead] = useState(false);
  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadSaved, setLeadSaved] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`${apiBase}/api/public/bots/${slug}/config`)
      .then((r) => (r.ok ? r.json() : Promise.reject('unavailable')))
      .then((d: BotConfig) => setCfg(d))
      .catch(() => setErr('This assistant is currently unavailable.'));
  }, [apiBase, slug]);

  // Subscribe to live human-agent takeover messages
  useEffect(() => {
    if (!convId) return;
    const es = new EventSource(`${apiBase}/api/public/bots/${slug}/conversations/${convId}/stream`);
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data);
        if (ev.type === 'mode' && ev.payload?.mode === 'human') {
          setHumanMode(ev.payload.agent_name || 'Support');
        } else if (ev.type === 'message' && ev.payload?.role === 'agent') {
          setHumanMode(ev.payload.agent_name || 'Support');
          setMsgs((prev) => [...prev, { id: ev.payload.id, role: 'agent', content: ev.payload.content, agentName: ev.payload.agent_name }]);
        }
      } catch {}
    };
    return () => es.close();
  }, [apiBase, slug, convId]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [msgs, streaming]);

  // Expose window.SiteLM API for floating instance
  useEffect(() => {
    if (inline) return;
    (window as any).SiteLM = {
      open: () => setOpen(true),
      close: () => setOpen(false),
      toggle: () => setOpen((o) => !o),
      identify: (u: { name?: string; email?: string }) => {
        if (u.name) setLeadName(u.name);
        if (u.email) setLeadEmail(u.email);
      },
      ask: (q: string) => {
        setOpen(true);
        setTimeout(() => sendMessage(q), 50);
      },
    };
  }, [inline, cfg, convId]);

  const app = { ...DEFAULT_APP, ...(cfg?.appearance || {}) };
  const effectiveTheme = app.theme === 'dark' || app.theme === 'light' ? app.theme : (defaultTheme || 'auto');
  const dark = effectiveTheme === 'dark' ||
    (effectiveTheme === 'auto' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const paused = cfg?.status === 'paused';
  const left = app.position === 'bottom-left';

  async function sendMessage(text?: string) {
    const q = (text ?? input).trim();
    if (!q || streaming || paused) return;
    setErr(null);
    setInput('');
    setMsgs((p) => [...p, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setStreaming(true);

    try {
      const resp = await fetch(`${apiBase}/api/public/bots/${slug}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: convId,
          message: q,
          channel: inline ? 'inline' : 'widget',
          page_url: location.href,
          visitor_name: leadName,
          visitor_email: leadEmail,
        }),
      });
      if (!resp.ok) {
        const j = await resp.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${resp.status}`);
      }
      const reader = resp.body!.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let evName = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            const payload = JSON.parse(line.slice(5).trim());
            if (evName === 'meta' && payload.conversation_id) setConvId(payload.conversation_id);
            else if (evName === 'citations') {
              setMsgs((prev) => prev.map((m, i) => (i === prev.length - 1 ? { ...m, citations: payload.citations } : m)));
            } else if (evName === 'delta') {
              setMsgs((prev) => prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: m.content + payload.content } : m)));
            } else if (evName === 'done' && payload.message_id) {
              setMsgs((prev) => prev.map((m, i) => (i === prev.length - 1 ? { ...m, id: payload.message_id } : m)));
            }
          }
        }
      }
    } catch (e: any) {
      setErr(e?.message || 'Connection interrupted. Please retry.');
      setMsgs((prev) => prev.slice(0, -1));
    } finally {
      setStreaming(false);
    }
  }

  async function sendFeedback(idx: number, msgId: string | undefined, fb: 'up' | 'down') {
    if (!msgId) return;
    setMsgs((prev) => prev.map((m, i) => (i === idx ? { ...m, feedback: fb } : m)));
    await fetch(`${apiBase}/api/public/bots/${slug}/messages/${msgId}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback: fb }),
    }).catch(() => {});
  }

  async function requestHuman() {
    if (!convId) { setShowLead(true); return; }
    await fetch(`${apiBase}/api/public/bots/${slug}/escalate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversation_id: convId, reason: 'Visitor clicked Talk to a person' }),
    }).catch(() => {});
    setShowLead(true);
  }

  async function submitLead(e: Event) {
    e.preventDefault();
    if (!leadEmail.includes('@')) return;
    const r = await fetch(`${apiBase}/api/public/bots/${slug}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversation_id: convId, name: leadName, email: leadEmail, page_url: location.href, summary: msgs[0]?.content || 'Support request' }),
    });
    if (r.ok) { setLeadSaved(true); setShowLead(false); }
  }

  return (
    <>
      {!inline && !open && (
        <button class={`launcher${left ? ' left' : ''}`} style={{ background: app.brandColor }} onClick={() => setOpen(true)} aria-label="Open chat">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </button>
      )}
      {open && (
        <div class={`shell ${inline ? 'inline' : 'floating'}${left ? ' left' : ''}${dark ? ' dark' : ''}`}>
          <div class="head" style={{ background: app.brandColor }}>
            <div class="head-left">
              <div class="avatar">{(app.displayTitle || 'S')[0].toUpperCase()}</div>
              <div style="min-width:0">
                <div class="title">{app.displayTitle}</div>
                <div class="sub">{humanMode ? `Connected with ${humanMode}` : paused ? 'Currently offline' : `Grounded in ${cfg?.pages_indexed ?? 0} docs pages`}</div>
              </div>
            </div>
            {!inline && <button class="close-btn" onClick={() => setOpen(false)} aria-label="Close chat">×</button>}
          </div>
          <div class="body" ref={bodyRef}>
            {paused && <div class="banner warn">This assistant is paused while docs are updated. Leave your email below for support.</div>}
            {err && <div class="banner err">{err}</div>}
            {leadSaved && <div class="banner ok">Details received. Support will follow up at {leadEmail} if you close this tab.</div>}
            {humanMode && <div class="banner ok">{humanMode} joined the chat. AI replies are paused.</div>}

            {!showLead && !paused && (
              <div class="bubble-bot">
                {app.welcomeMessage}
                {msgs.length === 0 && app.starterPrompts?.length > 0 && (
                  <div class="starters">
                    {app.starterPrompts.map((s) => (
                      <button class="starter" key={s} onClick={() => sendMessage(s)}>{s}</button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showLead || paused ? (
              <form class="lead-box" onSubmit={submitLead}>
                <div><label>Your name</label><input class="input" value={leadName} onInput={(e: any) => setLeadName(e.target.value)} placeholder="Alex Rivera" /></div>
                <div><label>Work email</label><input class="input" type="email" required value={leadEmail} onInput={(e: any) => setLeadEmail(e.target.value)} placeholder="alex@company.com" /></div>
                <button class="btn-primary" style={{ background: app.brandColor }} type="submit">Send details to support</button>
                {!paused && <button type="button" class="starter" onClick={() => setShowLead(false)}>Back to chat</button>}
              </form>
            ) : msgs.map((m, i) => (
              m.role === 'user' ? (
                <div class="bubble-user" style={{ background: app.brandColor }} key={i}>{m.content}</div>
              ) : m.role === 'agent' ? (
                <div class="bubble-agent" key={i}><div class="agent-tag">{m.agentName || 'Support'}</div>{m.content}</div>
              ) : (
                <div class="bubble-bot" key={i}>
                  {m.content || (streaming && i === msgs.length - 1 ? 'Searching docs...' : '')}
                  {app.showCitations && m.citations && m.citations.length > 0 && (
                    <div class="cites">
                      {m.citations.map((c) => (
                        <a class="cite" key={c.number} href={c.url} target="_blank" rel="noreferrer">[{c.number}] {c.title}</a>
                      ))}
                    </div>
                  )}
                  {m.id && (
                    <div class="msg-foot">
                      <span>
                        <button class={m.feedback === 'up' ? 'active' : ''} onClick={() => sendFeedback(i, m.id, 'up')}>Helpful</button>
                        <button class={m.feedback === 'down' ? 'active' : ''} onClick={() => sendFeedback(i, m.id, 'down')}>Not helpful</button>
                      </span>
                      {app.allowHumanHandoff && !humanMode && (
                        <button class="handoff-link" onClick={requestHuman}>Talk to a person</button>
                      )}
                    </div>
                  )}
                </div>
              )
            ))}
          </div>
          {!showLead && (
            <form class="composer" onSubmit={(e) => { e.preventDefault(); sendMessage(); }}>
              <div class="comp-row">
                <input class="input" disabled={paused} value={input} onInput={(e: any) => setInput(e.target.value)} placeholder={paused ? 'Chat unavailable while paused' : 'Ask a follow-up question...'} />
                <button class="btn-primary" style={{ background: app.brandColor }} disabled={paused || streaming} type="submit">Send</button>
              </div>
              {!app.whiteLabel && <div class="powered">Powered by SiteLM</div>}
            </form>
          )}
        </div>
      )}
    </>
  );
}

function mount(host: HTMLElement, apiBase: string, slug: string, inline: boolean, theme?: string) {
  if ((host as any).__sitelmMounted) return;
  (host as any).__sitelmMounted = true;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = WIDGET_CSS;
  const root = document.createElement('div');
  shadow.append(style, root);
  render(<WidgetApp apiBase={apiBase} slug={slug} inline={inline} defaultTheme={theme} />, root);
}

function init() {
  const script = document.currentScript as HTMLScriptElement | null ||
    document.querySelector<HTMLScriptElement>('script[data-bot], script[src*="widget.js"]');
  const src = script?.src || '';
  const apiBase = src ? new URL(src, location.href).origin : location.origin;
  const defaultBot = script?.getAttribute('data-bot') || '';
  const theme = script?.getAttribute('data-theme') || undefined;

  document.querySelectorAll<HTMLElement>('[data-sitelm-inline]').forEach((el) => {
    const slug = el.getAttribute('data-sitelm-inline') || defaultBot;
    if (slug) mount(el, apiBase, slug, true, theme);
  });

  if (defaultBot) {
    const floatHost = document.createElement('div');
    document.body.appendChild(floatHost);
    mount(floatHost, apiBase, defaultBot, false, theme);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
