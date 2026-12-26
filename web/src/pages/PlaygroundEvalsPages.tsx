import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, RefreshCw, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, CitationPill, Panel, StatusPill } from '../components/ui';

export function PlaygroundPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [query, setQuery] = useState('How do I configure automatic TLS with Cloudflare proxy?');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function runQuery(q?: string) {
    const text = (q ?? query).trim();
    if (!text) return;
    setLoading(true);
    try {
      const res = await api(`/api/bots/${id}/playground`, { method: 'POST', body: JSON.stringify({ query: text }) });
      setResult({ query: text, ...res });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { runQuery(); }, [id]);

  return (
    <AppShell
      user={user}
      botId={id}
      title="Answer tester"
      subtitle="Test customer questions against your synced pages and inspect every matched source before publishing."
      fullBleed
      actions={
        <>
          <Badge tone="neutral"><Sparkles className="w-3 h-3" /> {result?.model || 'Verified match'}</Badge>
          <Button variant="secondary" onClick={() => setResult(null)}><RefreshCw className="w-3.5 h-3.5" /> Reset session</Button>
        </>
      }
    >
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_480px] min-h-[calc(100vh-88px)]">
        <div className="p-5 flex flex-col justify-between gap-4 bg-canvas">
          <div className="flex flex-col gap-4">
            {result && (
              <>
                <div className="flex justify-end">
                  <div className="bg-accent text-white rounded-[10px] px-4 py-2.5 text-[13px] max-w-md">{result.query}</div>
                </div>
                <Panel className="p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-fg">Grounded response</span>
                    <span className="text-fg-muted tnum">{result.latency_ms} ms · {result.tokens} tokens · ${(result.cost_usd || 0).toFixed(4)}</span>
                  </div>
                  <p className="text-[13px] text-fg leading-relaxed whitespace-pre-wrap">{result.answer}</p>
                  {result.citations?.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {result.citations.map((c: any) => <CitationPill key={c.number} {...c} />)}
                    </div>
                  )}
                </Panel>
              </>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); runQuery(); }} className="bg-surface border border-border rounded-[10px] p-2.5 flex items-center gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ask a test question to inspect retrieval..." className="flex-1 bg-transparent px-2 text-[13px] text-fg outline-none" />
            <Button type="submit" variant="primary" size="sm" disabled={loading}><Send className="w-3.5 h-3.5" /> {loading ? 'Running...' : 'Run query'}</Button>
          </form>
        </div>

        <div className="bg-sidebar border-l border-border-subtle p-5 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-fg">Matched sources</h2>
            <StatusPill label={result?.trace?.mode === 'hybrid' ? 'Meaning + keyword' : 'Keyword + Q&A'} tone="accent" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Panel className="p-3"><div className="text-[11px] text-fg-muted">Prepare</div><div className="text-sm font-semibold text-fg tnum">{result?.trace?.embedding_ms ?? 0} ms</div></Panel>
            <Panel className="p-3"><div className="text-[11px] text-fg-muted">Search</div><div className="text-sm font-semibold text-ok tnum">{result?.trace?.search_ms ?? 0} ms</div></Panel>
            <Panel className="p-3"><div className="text-[11px] text-fg-muted">Confidence</div><div className="text-sm font-semibold text-ok tnum">{Math.round((result?.trace?.confidence ?? 0) * 100)}%</div></Panel>
          </div>
          {(result?.trace?.chunks || []).map((c: any) => (
            <Panel key={c.rank} className="p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <CitationPill number={c.rank} title={c.title} url={c.url} />
                <Badge tone="ok">{Math.round((c.rrf_score || 0) * 100)}% match</Badge>
              </div>
              <div className="flex items-center gap-3 text-[11px] tnum">
                <span className="font-semibold text-accent-text">Meaning {Math.round((c.vector_score || 0) * 100)}%</span>
                <span className="font-semibold text-fg-secondary">Keyword {Math.round((c.keyword_score || 0) * 100)}%</span>
                <span className="text-fg-muted">{c.tokens} tokens</span>
              </div>
              <p className="text-xs text-fg-secondary leading-relaxed">{c.excerpt}</p>
            </Panel>
          ))}
        </div>
      </div>
    </AppShell>
  );
}

export function EvalsPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [runs, setRuns] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [running, setRunning] = useState(false);

  const load = () =>
    api(`/api/bots/${id}/evals`).then((d) => {
      const r = d.runs || [];
      setRuns(r);
      if (r[0]?.results?.length) setSelected(r[0].results[r[0].results.length - 1]);
    });
  useEffect(() => { load(); }, [id]);

  const latest = runs[0];

  return (
    <AppShell
      user={user}
      botId={id}
      title="Accuracy evals"
      subtitle="Run golden Q&A regression suites before switching models, prompts, or chunking settings."
      actions={
        <Button variant="primary" disabled={running} onClick={async () => { setRunning(true); await api(`/api/bots/${id}/evals/run`, { method: 'POST' }); setRunning(false); load(); }}>
          <ShieldCheck className="w-4 h-4" /> {running ? 'Running...' : 'Run eval suite'}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {latest && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Panel className="p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-fg">{latest.model_a} (Active)</h2><StatusPill label="Winner" tone="ok" /></div>
              <div className="grid grid-cols-4 gap-3">
                <div><div className="text-[11px] text-fg-muted">Pass rate</div><div className="text-xl font-bold text-ok tnum">{latest.pass_rate_a.toFixed(1)}%</div></div>
                <div><div className="text-[11px] text-fg-muted">Citations</div><div className="text-xl font-bold text-fg tnum">{latest.citation_match_a.toFixed(1)}%</div></div>
                <div><div className="text-[11px] text-fg-muted">Latency</div><div className="text-xl font-bold text-fg tnum">{latest.latency_ms_a} ms</div></div>
                <div><div className="text-[11px] text-fg-muted">Cost</div><div className="text-xl font-bold text-fg tnum">${latest.cost_a.toFixed(2)}</div></div>
              </div>
            </Panel>
            <Panel className="p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-fg">{latest.model_b} (Candidate)</h2><StatusPill label="Local ($0)" tone="accent" /></div>
              <div className="grid grid-cols-4 gap-3">
                <div><div className="text-[11px] text-fg-muted">Pass rate</div><div className="text-xl font-bold text-warn tnum">{latest.pass_rate_b.toFixed(1)}%</div></div>
                <div><div className="text-[11px] text-fg-muted">Citations</div><div className="text-xl font-bold text-fg tnum">{latest.citation_match_b.toFixed(1)}%</div></div>
                <div><div className="text-[11px] text-fg-muted">Latency</div><div className="text-xl font-bold text-fg tnum">{latest.latency_ms_b} ms</div></div>
                <div><div className="text-[11px] text-fg-muted">Cost</div><div className="text-xl font-bold text-ok tnum">$0.00</div></div>
              </div>
            </Panel>
          </div>
        )}

        <Panel className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-subtle border-b border-border-subtle text-xs font-semibold text-fg-secondary">
                <th className="px-4 py-3">Golden question</th>
                <th className="px-4 py-3">Active model</th>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Delta</th>
                <th className="px-4 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {(latest?.results || []).map((r: any, idx: number) => (
                <tr key={idx} className="hover:bg-canvas/60">
                  <td className="px-4 py-3">
                    <div className="text-[13px] font-medium text-fg">{r.question}</div>
                    <div className="text-[11px] text-accent-text">Expected: {r.expected_source}</div>
                  </td>
                  <td className="px-4 py-3"><StatusPill label={r.status_a} tone={r.status_a === 'Pass' ? 'ok' : 'warn'} /></td>
                  <td className="px-4 py-3"><StatusPill label={r.status_b} tone={r.status_b === 'Pass' ? 'ok' : r.status_b === 'Missing cite' ? 'warn' : 'danger'} /></td>
                  <td className="px-4 py-3 text-xs text-fg-muted tnum">+{r.delta_ms}ms</td>
                  <td className="px-4 py-3 text-right"><Button variant="secondary" size="sm" onClick={() => setSelected(r)}>Diff</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        {selected && (
          <Panel className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-fg">Diff: {selected.question}</h3>
              <Badge tone="danger"><AlertTriangle className="w-3 h-3" /> Grounding check</Badge>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg bg-ok-bg p-3 text-xs"><div className="font-semibold text-ok mb-1">Active model</div><div className="text-fg">{selected.answer_a}</div></div>
              <div className="rounded-lg bg-danger-bg p-3 text-xs"><div className="font-semibold text-danger mb-1">Candidate model</div><div className="text-fg">{selected.answer_b}</div></div>
            </div>
          </Panel>
        )}
      </div>
    </AppShell>
  );
}
