import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Monitor,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, CitationPill, Input, Panel, Textarea, ToggleRow } from '../components/ui';
import { api } from '../lib/api';
import { useCapabilities } from '../lib/capabilities';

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

const DEFAULT_APP: Appearance = {
  displayTitle: 'Support Assistant',
  welcomeMessage: 'Ask anything about setup, billing, or APIs.',
  brandColor: '#1D4ED8',
  starterPrompts: ['How do I configure custom domains?', 'What are the API rate limits?', 'How do I self-host with Docker?'],
  showCitations: true,
  allowHumanHandoff: true,
  whiteLabel: true,
  position: 'bottom-right',
  theme: 'auto',
};

const SWATCHES = ['#1D4ED8', '#0F766E', '#4F46E5', '#B45309', '#BE123C', '#18181B'];

export function AppearancePage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const capabilities = useCapabilities();
  const sandboxWhiteLabelLocked =
    capabilities.edition === 'cloud' && capabilities.plan?.white_label === false;
  const [bot, setBot] = useState<any>(null);
  const [app, setApp] = useState<Appearance>(DEFAULT_APP);
  const [newStarter, setNewStarter] = useState('');
  const [mode, setMode] = useState<'floating' | 'hosted' | 'mobile'>('floating');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api<{ bot: any }>(`/api/bots/${id}`).then((d) => {
      setBot(d.bot);
      if (d.bot?.appearance) {
        setApp({ ...DEFAULT_APP, ...d.bot.appearance });
      }
    });
  }, [id]);

  async function save() {
    setSaving(true);
    try {
      await api(`/api/bots/${id}/appearance`, { method: 'PATCH', body: JSON.stringify(app) });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  function addStarter() {
    const t = newStarter.trim();
    if (!t) return;
    setApp((a) => ({ ...a, starterPrompts: [...(a.starterPrompts || []), t] }));
    setNewStarter('');
  }

  const brand = app.brandColor || '#1D4ED8';
  const darkPreview = app.theme === 'dark';

  return (
    <AppShell
      user={user}
      botId={id}
      title="Appearance"
      subtitle="Synced 1:1 with hosted chat, inline docs embed, and floating /widget.js"
      actions={
        <>
          {bot?.slug && (
            <a href={`/chat/${bot.slug}`} target="_blank" rel="noreferrer">
              <Button variant="secondary" size="sm">
                <ExternalLink className="w-3.5 h-3.5" /> Open hosted chat
              </Button>
            </a>
          )}
          <Button variant="primary" size="sm" onClick={save} disabled={saving}>
            {saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {saved ? 'Saved & synced' : saving ? 'Saving...' : 'Save appearance'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Editor Controls */}
        <Panel className="lg:col-span-5 p-5 flex flex-col gap-4">
          <Input
            label="Display title"
            value={app.displayTitle}
            onChange={(e) => setApp({ ...app, displayTitle: e.target.value })}
          />
          <Textarea
            label="Welcome message"
            rows={2}
            value={app.welcomeMessage}
            onChange={(e) => setApp({ ...app, welcomeMessage: e.target.value })}
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-fg">Brand color</label>
            <div className="flex items-center gap-2 flex-wrap">
              {SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setApp({ ...app, brandColor: hex })}
                  className={`w-7 h-7 rounded-lg cursor-pointer border-2 ${app.brandColor === hex ? 'border-fg scale-105' : 'border-transparent'}`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Set color ${hex}`}
                />
              ))}
              <input
                type="text"
                value={app.brandColor}
                onChange={(e) => setApp({ ...app, brandColor: e.target.value })}
                className="h-8 w-24 rounded-md border border-border bg-surface px-2 text-xs font-mono text-fg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Widget position</label>
              <select
                value={app.position}
                onChange={(e) => setApp({ ...app, position: e.target.value })}
                className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg"
              >
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-fg">Default theme</label>
              <select
                value={app.theme}
                onChange={(e) => setApp({ ...app, theme: e.target.value })}
                className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg"
              >
                <option value="auto">Auto (system)</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-fg">Starter prompts</label>
            <div className="flex flex-col gap-1.5">
              {(app.starterPrompts || []).map((p, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-subtle px-3 py-1.5 text-xs text-fg">
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    onClick={() => setApp({ ...app, starterPrompts: app.starterPrompts.filter((_, i) => i !== idx) })}
                    className="text-fg-muted hover:text-danger cursor-pointer"
                    aria-label="Remove starter"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={newStarter}
                onChange={(e) => setNewStarter(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addStarter())}
                placeholder="Add starter question..."
                className="flex-1 h-9 rounded-lg border border-border bg-surface px-3 text-xs text-fg placeholder:text-fg-muted"
              />
              <Button type="button" variant="secondary" size="sm" onClick={addStarter}>
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
          </div>

          <div className="border-t border-border-subtle pt-4 flex flex-col gap-3">
            <ToggleRow
              title="Show source citations"
              description="Render clickable [1] source badges under answers"
              checked={app.showCitations}
              onChange={(v) => setApp({ ...app, showCitations: v })}
            />
            <ToggleRow
              title="Allow human handoff"
              description="Display Talk to a person button for inbox escalation"
              checked={app.allowHumanHandoff}
              onChange={(v) => setApp({ ...app, allowHumanHandoff: v })}
            />
            <ToggleRow
              title="White-label mode"
              description={
                sandboxWhiteLabelLocked
                  ? 'Included on Cloud Pro ($29/mo) and above — Sandbox displays Powered by SiteLM.'
                  : 'Hide Powered by SiteLM footer (always free in OSS)'
              }
              checked={sandboxWhiteLabelLocked ? false : app.whiteLabel}
              onChange={(v) => {
                if (!sandboxWhiteLabelLocked) setApp({ ...app, whiteLabel: v });
              }}
            />
            {sandboxWhiteLabelLocked && (
              <Link to="/settings/billing" className="text-xs font-semibold text-accent-text hover:underline -mt-1.5">
                Upgrade to Cloud Pro to remove Powered by SiteLM
              </Link>
            )}
          </div>
        </Panel>

        {/* Live Synced Preview */}
        <Panel className="lg:col-span-7 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-fg">Live preview</h2>
              <p className="text-xs text-fg-secondary">Updates immediately as you edit</p>
            </div>
            <div className="inline-flex rounded-lg border border-border bg-subtle p-0.5 text-xs">
              {[
                { key: 'floating', label: 'Floating', icon: Sparkles },
                { key: 'hosted', label: 'Hosted', icon: Monitor },
                { key: 'mobile', label: 'Mobile', icon: Smartphone },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setMode(t.key as any)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      mode === t.key ? 'bg-surface text-fg border border-border-subtle' : 'text-fg-secondary'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`rounded-xl border border-border-subtle p-5 min-h-[500px] flex ${
              mode === 'floating' ? (app.position === 'bottom-left' ? 'justify-start items-end' : 'justify-end items-end') : 'justify-center items-center'
            } ${darkPreview ? 'bg-[#0A0F1C]' : 'bg-canvas'}`}
          >
            <div
              className={`rounded-2xl border overflow-hidden flex flex-col ${
                mode === 'mobile' ? 'w-[300px] h-[460px]' : mode === 'hosted' ? 'w-full max-w-[560px] h-[460px]' : 'w-[360px] h-[460px]'
              } ${darkPreview ? 'bg-[#111827] border-[#263244] text-[#F1F5F9]' : 'bg-white border-[#E2E8F0] text-[#0F172A]'}`}
            >
              {/* Preview Header */}
              <div className="px-4 py-3 text-white flex items-center justify-between" style={{ backgroundColor: brand }}>
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-white/20 text-white font-bold text-xs flex items-center justify-center">
                    {(app.displayTitle || 'S')[0].toUpperCase()}
                  </span>
                  <div>
                    <div className="text-[13px] font-semibold leading-tight">{app.displayTitle || 'Assistant'}</div>
                    <div className="text-[10px] opacity-85">Grounded in your docs</div>
                  </div>
                </div>
                {app.allowHumanHandoff && (
                  <span className="text-[10px] font-semibold bg-white/20 px-2 py-0.5 rounded-full">Human</span>
                )}
              </div>

              {/* Preview Body */}
              <div className="flex-1 p-4 flex flex-col gap-3 overflow-y-auto">
                <div className={`rounded-xl p-3 text-xs leading-relaxed border ${darkPreview ? 'bg-[#1E293B] border-[#334155]' : 'bg-[#F8FAFC] border-[#E2E8F0]'}`}>
                  <div className="font-medium mb-2">{app.welcomeMessage}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(app.starterPrompts || []).slice(0, 3).map((s, i) => (
                      <span
                        key={i}
                        className={`text-[11px] px-2 py-1 rounded-md border ${darkPreview ? 'border-[#334155] text-[#CBD5E1]' : 'border-[#CBD5E1] bg-white text-[#334155]'}`}
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <div className="text-white text-xs px-3 py-2 rounded-xl rounded-br-sm max-w-[80%]" style={{ backgroundColor: brand }}>
                    How do I add a custom domain?
                  </div>
                </div>

                <div className={`rounded-xl p-3 text-xs leading-relaxed border flex flex-col gap-2 ${darkPreview ? 'bg-[#1E293B] border-[#334155]' : 'bg-white border-[#E2E8F0]'}`}>
                  <div>Point a CNAME record to cname.sitelm.com. Automatic SSL finishes in under 60 seconds.</div>
                  {app.showCitations && (
                    <div className="flex flex-wrap gap-1.5">
                      <CitationPill number={1} title="Custom domains & TLS" />
                    </div>
                  )}
                </div>
              </div>

              {/* Preview Composer */}
              <div className={`p-3 border-t ${darkPreview ? 'border-[#263244]' : 'border-[#E2E8F0]'}`}>
                <div className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-xs ${darkPreview ? 'border-[#334155] text-[#94A3B8]' : 'border-[#CBD5E1] text-[#64748B]'}`}>
                  <span>Ask a question...</span>
                  <span className="w-6 h-6 rounded-md text-white flex items-center justify-center" style={{ backgroundColor: brand }}>
                    <Send className="w-3 h-3" />
                  </span>
                </div>
                {(sandboxWhiteLabelLocked || !app.whiteLabel) && (
                  <div className="text-center text-[10px] opacity-60 mt-1.5">Powered by SiteLM</div>
                )}
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </AppShell>
  );
}

export function InstallPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [bot, setBot] = useState<any>(null);
  const [tab, setTab] = useState<'html' | 'inline' | 'react' | 'wordpress' | 'webflow'>('html');
  const [copied, setCopied] = useState('');
  const [domainResult, setDomainResult] = useState<any[] | null>(null);

  useEffect(() => {
    api<{ bot: any }>(`/api/bots/${id}`).then((d) => setBot(d.bot));
  }, [id]);

  const slug = bot?.slug || 'sitelm-docs';
  const origin = window.location.origin;

  const snippets: Record<string, string> = {
    html: `<script defer src="${origin}/widget.js" data-bot="${slug}"></script>`,
    inline: `<!-- Place where you want the docs assistant rendered -->\n<div style="height: 520px" data-sitelm-inline="${slug}"></div>\n<script defer src="${origin}/widget.js" data-bot="${slug}"></script>`,
    react: `// app/layout.tsx or components/SupportWidget.tsx\nimport Script from 'next/script';\n\nexport function SupportWidget() {\n  return (\n    <Script\n      src="${origin}/widget.js"\n      data-bot="${slug}"\n      strategy="afterInteractive"\n    />\n  );\n}`,
    wordpress: `<!-- Add to Appearance → Theme File Editor → footer.php\n     or any Custom HTML / Header & Footer plugin -->\n<script defer src="${origin}/widget.js" data-bot="${slug}"></script>`,
    webflow: `<!-- Project Settings → Custom Code → Footer Code -->\n<script defer src="${origin}/widget.js" data-bot="${slug}"></script>`,
  };

  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 2000);
  }

  async function verifyDomains() {
    const res = await api<{ domains: any[] }>(`/api/bots/${id}/verify-domains`, { method: 'POST' });
    setDomainResult(res.domains || []);
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="Install & share"
      subtitle="Embed your isolated chat widget (10 KB, never clashes with your site CSS) or share the hosted chat link"
      actions={
        <a href="/embed-demo" target="_blank" rel="noreferrer">
          <Button variant="secondary" size="sm">
            <ExternalLink className="w-3.5 h-3.5" /> Open live embed demo
          </Button>
        </a>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel className="lg:col-span-2 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap gap-1.5 border-b border-border-subtle pb-3">
            {[
              { k: 'html', l: 'HTML script' },
              { k: 'inline', l: 'Inline container' },
              { k: 'react', l: 'React / Next.js' },
              { k: 'wordpress', l: 'WordPress' },
              { k: 'webflow', l: 'Shopify / Webflow' },
            ].map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setTab(t.k as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  tab === t.k ? 'bg-accent-soft text-accent-text border border-accent-border' : 'text-fg-secondary hover:bg-subtle'
                }`}
              >
                {t.l}
              </button>
            ))}
          </div>

          <div className="relative rounded-xl bg-slate-950 text-slate-100 p-4 font-mono text-xs overflow-x-auto leading-relaxed">
            <pre>{snippets[tab]}</pre>
            <Button
              size="sm"
              variant="secondary"
              className="absolute top-3 right-3"
              onClick={() => copy('snippet', snippets[tab])}
            >
              {copied === 'snippet' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied === 'snippet' ? 'Copied' : 'Copy'}
            </Button>
          </div>

          <div className="pt-2 border-t border-border-subtle">
            <h3 className="text-sm font-semibold text-fg mb-2">JavaScript control API</h3>
            <div className="rounded-xl bg-subtle border border-border-subtle p-4 font-mono text-xs text-fg-secondary leading-relaxed overflow-x-auto">
              <div>window.SiteLM.open();</div>
              <div>window.SiteLM.close();</div>
              <div>window.SiteLM.toggle();</div>
              <div>window.SiteLM.identify({`{ name: 'Priya', email: 'priya@acme.io' }`});</div>
            </div>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel className="p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Globe className="w-4 h-4 text-accent-text" /> Hosted share link
            </div>
            <div className="rounded-lg bg-subtle border border-border-subtle px-3 py-2 font-mono text-xs text-fg break-all">
              {origin}/chat/{slug}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" className="flex-1" onClick={() => copy('hosted', `${origin}/chat/${slug}`)}>
                <Copy className="w-3.5 h-3.5" /> {copied === 'hosted' ? 'Copied' : 'Copy URL'}
              </Button>
              <a href={`/chat/${slug}`} target="_blank" rel="noreferrer" className="flex-1">
                <Button variant="primary" size="sm" className="w-full">
                  <ExternalLink className="w-3.5 h-3.5" /> Open
                </Button>
              </a>
            </div>
          </Panel>

          <Panel className="p-5 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <ShieldCheck className="w-4 h-4 text-ok" /> CORS allowed domains
            </div>
            <p className="text-xs text-fg-secondary">Only these origins are configured to embed your bot.</p>
            <div className="flex flex-wrap gap-1.5">
              {(bot?.allowed_domains || ['*']).map((d: string) => (
                <Badge key={d} tone="neutral">{d}</Badge>
              ))}
            </div>
            <Button variant="secondary" size="sm" onClick={verifyDomains}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Verify allowed origins
            </Button>
            {domainResult && (
              <div className="flex flex-col gap-1 pt-1">
                {domainResult.map((r) => (
                  <div key={r.domain} className="text-xs text-ok flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" /> {r.domain} — {r.status}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </AppShell>
  );
}
