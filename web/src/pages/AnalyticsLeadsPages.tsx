import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BarChart3,
  Download,
  Mail,
  MessageSquare,
  Save,
  Settings2,
  ThumbsUp,
  TrendingDown,
  Users,
} from 'lucide-react';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, EmptyState, Input, Modal, Panel, StatusPill, ToggleRow } from '../components/ui';
import { api, relTime } from '../lib/api';

export function AnalyticsPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [data, setData] = useState<any>(null);
  const [bot, setBot] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api(`/api/bots/${id}/analytics`),
      api(`/api/bots/${id}`).then((d) => d.bot),
    ])
      .then(([an, b]) => {
        setData(an);
        setBot(b);
      })
      .finally(() => setLoading(false));
  }, [id]);

  const weekly: { week: string; ai: number; escalated: number }[] = data?.weekly || [];
  const maxWeek = Math.max(1, ...weekly.map((w) => w.ai + w.escalated));
  const promptTok = data?.prompt_tokens ?? 0;
  const compTok = data?.completion_tokens ?? 0;
  const totalTok = Math.max(1, promptTok + compTok);
  const promptPct = Math.round((promptTok / totalTok) * 100);

  return (
    <AppShell
      user={user}
      botId={id}
      title="Analytics & BYO cost"
      subtitle={`Last 30 days · ${bot?.name || 'Chatbot'} · zero per-message markup`}
      actions={
        <a href={`/api/bots/${id}/leads.csv`}>
          <Button variant="secondary" size="sm">
            <Download className="w-3.5 h-3.5" /> Export leads CSV
          </Button>
        </a>
      }
    >
      {loading ? (
        <div className="text-sm text-fg-muted py-12 text-center">Loading analytics...</div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* 4 KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Panel className="p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Messages (30d)</span>
                <MessageSquare className="w-4 h-4 text-fg-muted" />
              </div>
              <div className="text-2xl font-bold text-fg tnum">{(data?.total_messages_30d ?? 0).toLocaleString()}</div>
              <div className="text-xs text-fg-muted">Self-hosted direct stream</div>
            </Panel>

            <Panel className="p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Answer satisfaction</span>
                <ThumbsUp className="w-4 h-4 text-fg-muted" />
              </div>
              <div className="text-2xl font-bold text-fg tnum">{(data?.csat_pct ?? 100).toFixed(1)}%</div>
              <div className="text-xs text-fg-muted tnum">Based on {data?.ratings_count ?? 0} ratings</div>
            </Panel>

            <Panel className="p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>BYO LLM spend (30d)</span>
                <BarChart3 className="w-4 h-4 text-fg-muted" />
              </div>
              <div className="text-2xl font-bold text-fg tnum">${(data?.cost_usd_30d ?? 0) < 0.1 && (data?.cost_usd_30d ?? 0) > 0 ? (data?.cost_usd_30d ?? 0).toFixed(4) : (data?.cost_usd_30d ?? 0).toFixed(2)}</div>
              <div className="text-xs text-fg-muted tnum">{(promptTok + compTok).toLocaleString()} total tokens</div>
            </Panel>

            <Panel className="p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-fg-secondary">
                <span>Estimated savings vs SaaS</span>
                <TrendingDown className="w-4 h-4 text-ok" />
              </div>
              <div className="text-2xl font-bold text-ok tnum">${(data?.savings_usd_mo ?? 129).toFixed(0)}/mo</div>
              <div className="text-xs text-fg-muted">vs $129/mo hosted chatbot tier</div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 6-week stacked bar chart */}
            <Panel className="p-5 lg:col-span-2 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-fg">Conversations by week</h2>
                  <p className="text-xs text-fg-secondary">AI-resolved vs escalated to live inbox</p>
                </div>
                <div className="flex items-center gap-3 text-xs text-fg-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-accent inline-block" /> AI resolved
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-warn inline-block" /> Escalated
                  </span>
                </div>
              </div>
              <div className="flex items-end justify-between gap-3 h-[210px] pt-6 px-2 border-b border-border-subtle">
                {weekly.length === 0 ? (
                  <div className="w-full text-center text-xs text-fg-muted pb-12">No weekly conversation data yet.</div>
                ) : (
                  weekly.map((w) => {
                    const aiH = Math.max(w.ai > 0 ? 10 : 0, Math.round((w.ai / maxWeek) * 160));
                    const escH = Math.max(w.escalated > 0 ? 8 : 0, Math.round((w.escalated / maxWeek) * 160));
                    return (
                      <div key={w.week} className="flex-1 flex flex-col items-center gap-2 min-w-0">
                        <span className="text-[11px] font-medium text-fg-muted tnum">{w.ai + w.escalated}</span>
                        <div className="w-full max-w-[44px] flex flex-col-reverse gap-0.5 rounded-t-md overflow-hidden">
                          {w.ai > 0 && <div className="bg-accent w-full rounded-t-sm" style={{ height: aiH }} title={`${w.ai} AI`} />}
                          {w.escalated > 0 && <div className="bg-warn w-full rounded-t-sm" style={{ height: escH }} title={`${w.escalated} escalated`} />}
                        </div>
                        <span className="text-[11px] font-semibold text-fg-secondary pb-2">{w.week}</span>
                      </div>
                    );
                  })
                )}
              </div>
            </Panel>

            {/* Token Split */}
            <Panel className="p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-sm font-semibold text-fg">Token & provider split</h2>
                <p className="text-xs text-fg-secondary">Active model: <span className="font-mono text-fg">{bot?.chat_model || 'auto'}</span></p>
              </div>
              <div className="w-full h-3 rounded-full bg-subtle overflow-hidden flex">
                <div className="bg-accent h-full" style={{ width: `${promptPct}%` }} />
                <div className="bg-ok h-full flex-1" />
              </div>
              <div className="flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-fg-secondary">
                    <span className="w-2.5 h-2.5 rounded-sm bg-accent" /> Prompt tokens
                  </span>
                  <span className="font-semibold text-fg tnum">{promptTok.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-fg-secondary">
                    <span className="w-2.5 h-2.5 rounded-sm bg-ok" /> Completion tokens
                  </span>
                  <span className="font-semibold text-fg tnum">{compTok.toLocaleString()}</span>
                </div>
                <div className="pt-2 border-t border-border-subtle flex items-center justify-between">
                  <span className="text-fg-secondary">Estimated billable cost</span>
                  <span className="font-bold text-fg tnum">${(data?.cost_usd_30d ?? 0).toFixed(4)}</span>
                </div>
              </div>
              <div className="mt-auto rounded-lg bg-subtle p-3 text-xs text-fg-secondary leading-relaxed">
                Switch to local Ollama models in Bot settings to bring inference spend to $0.00/mo.
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Top cited pages */}
            <Panel className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-border-subtle">
                <h2 className="text-sm font-semibold text-fg">Top cited pages</h2>
                <p className="text-xs text-fg-secondary">Most frequently referenced documentation URLs</p>
              </div>
              {(data?.top_cited || []).length === 0 ? (
                <div className="p-6 text-xs text-fg-muted text-center">Citations appear here once visitors ask grounded questions.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-subtle text-fg-secondary font-semibold border-b border-border-subtle">
                      <tr>
                        <th className="px-5 py-2.5">Source URL</th>
                        <th className="px-4 py-2.5 text-right">Citations</th>
                        <th className="px-4 py-2.5 text-right">CSAT</th>
                        <th className="px-5 py-2.5 text-right">Trend</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {data.top_cited.map((row: any) => (
                        <tr key={row.url} className="hover:bg-subtle/50">
                          <td className="px-5 py-3 font-mono text-fg truncate max-w-[260px]">
                            <a href={row.url} target="_blank" rel="noreferrer" title={row.url} className="text-accent-text hover:underline">{row.url.replace(/^https?:\/\/[^/]+/, '') || row.url}</a>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-fg tnum">{row.citations}</td>
                          <td className="px-4 py-3 text-right text-fg-secondary tnum">{row.csat}%</td>
                          <td className="px-5 py-3 text-right"><Badge tone="ok">{row.trend}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {/* Unanswered topics note */}
            <Panel className="p-5 flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-semibold text-fg">Documentation coverage tips</h2>
                <p className="text-xs text-fg-secondary">Keep retrieval confidence above 75% to cut escalations</p>
              </div>
              <div className="flex flex-col gap-2.5 text-xs">
                <div className="rounded-lg border border-border-subtle p-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-fg">Review downvoted answers in Knowledge</div>
                    <div className="text-fg-secondary mt-0.5">Convert missed questions into verified Q&amp;A pairs for a 2.0× retrieval boost.</div>
                  </div>
                  <Badge tone="accent">RAG</Badge>
                </div>
                <div className="rounded-lg border border-border-subtle p-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-fg">Compare models in Evals</div>
                    <div className="text-fg-secondary mt-0.5">Benchmark OpenAI against local Ollama before changing production defaults.</div>
                  </div>
                  <Badge tone="ok">Cost</Badge>
                </div>
                <div className="rounded-lg border border-border-subtle p-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-fg">Zero telemetry guarantee</div>
                    <div className="text-fg-secondary mt-0.5">All metrics stay inside your PostgreSQL database. Nothing phones home.</div>
                  </div>
                  <Badge tone="neutral">Private</Badge>
                </div>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export function LeadsPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [leads, setLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cfgOpen, setCfgOpen] = useState(false);
  const [leadCfg, setLeadCfg] = useState({ enabled: true, title: 'Want a human follow-up?', askName: true, askEmail: true, triggerAfterMsgs: 2 });
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api<{ leads: any[] }>(`/api/bots/${id}/leads`),
      api<{ bot: any }>(`/api/bots/${id}`),
    ])
      .then(([l, b]) => {
        setLeads(l.leads || []);
        if (b.bot?.lead_config && Object.keys(b.bot.lead_config).length > 0) {
          setLeadCfg((prev) => ({ ...prev, ...b.bot.lead_config }));
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  async function saveCfg() {
    await api(`/api/bots/${id}/lead-config`, { method: 'PATCH', body: JSON.stringify(leadCfg) });
    setSavedMsg('Lead form settings saved.');
    setCfgOpen(false);
    setTimeout(() => setSavedMsg(''), 3000);
  }

  return (
    <AppShell
      user={user}
      botId={id}
      title="Captured leads"
      subtitle="Visitor contacts submitted from your widget and hosted chat"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={() => setCfgOpen(true)}>
            <Settings2 className="w-3.5 h-3.5" /> Configure lead form
          </Button>
          <a href={`/api/bots/${id}/leads.csv`}>
            <Button variant="primary" size="sm">
              <Download className="w-3.5 h-3.5" /> Export CSV
            </Button>
          </a>
        </>
      }
    >
      {savedMsg && <div className="mb-4 rounded-lg bg-ok-bg text-ok px-3.5 py-2 text-xs font-semibold">{savedMsg}</div>}

      {loading ? (
        <div className="text-sm text-fg-muted py-12 text-center">Loading leads...</div>
      ) : leads.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          tag="Zero leads yet"
          title="No visitor leads captured"
          description="When visitors leave their email via the chat widget or request a follow-up, their details and conversation summary appear here."
        >
          <Button variant="primary" onClick={() => setCfgOpen(true)}>Configure lead form</Button>
        </EmptyState>
      ) : (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-subtle text-xs font-semibold text-fg-secondary border-b border-border-subtle">
                <tr>
                  <th className="px-5 py-3">Visitor</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Page</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Captured</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {leads.map((l) => (
                  <tr key={l.id} className="hover:bg-subtle/50">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-fg">{l.name || 'Anonymous visitor'}</div>
                      <div className="text-xs text-accent-text inline-flex items-center gap-1 mt-0.5">
                        <Mail className="w-3 h-3" /> {l.email}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-fg-secondary max-w-sm">{l.summary || 'Requested follow-up'}</td>
                    <td className="px-4 py-3.5 font-mono text-xs text-fg-muted truncate max-w-[200px]">{l.page_url || '—'}</td>
                    <td className="px-4 py-3.5">
                      <StatusPill label={l.status || 'new'} tone={l.status === 'qualified' ? 'ok' : 'accent'} />
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-fg-muted tnum">{relTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Modal open={cfgOpen} title="Configure lead capture form" onClose={() => setCfgOpen(false)}>
        <div className="flex flex-col gap-4">
          <ToggleRow
            title="Enable lead capture"
            description="Offer visitors a quick email form inside the chat drawer"
            checked={leadCfg.enabled}
            onChange={(v) => setLeadCfg((c) => ({ ...c, enabled: v }))}
          />
          <Input
            label="Form heading"
            value={leadCfg.title}
            onChange={(e) => setLeadCfg((c) => ({ ...c, title: e.target.value }))}
          />
          <ToggleRow
            title="Ask for name"
            description="Include an optional name field above email"
            checked={leadCfg.askName}
            onChange={(v) => setLeadCfg((c) => ({ ...c, askName: v }))}
          />
          <Input
            label="Prompt after messages"
            type="number"
            min={1}
            max={10}
            value={leadCfg.triggerAfterMsgs}
            onChange={(e) => setLeadCfg((c) => ({ ...c, triggerAfterMsgs: Number(e.target.value) || 2 }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCfgOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={saveCfg}><Save className="w-3.5 h-3.5" /> Save settings</Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
