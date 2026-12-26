import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  CreditCard,
  Globe,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { AppShell, User } from '../components/AppShell';
import { Badge, Button, Input, LogoMark, Panel } from '../components/ui';

export function PublicSignupPage({ onAuthed }: { onAuthed: (u: any) => void }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const initialPlan = params.get('plan') || 'pro';
  const initialUrl = params.get('url') || '';

  const [plan, setPlan] = useState(
    ['pro', 'agency', 'sandbox', 'business'].includes(initialPlan) ? initialPlan : 'pro'
  );
  const [name, setName] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [duplicate, setDuplicate] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setDuplicate(false);
    setLoading(true);
    try {
      const res = await api<{ user: User; bot_id?: string }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          workspace_name: workspace.trim(),
          email: email.trim(),
          password,
          plan,
          website_url: websiteUrl.trim(),
        }),
      });
      onAuthed(res.user);
      if (res.bot_id) {
        nav(`/bots/${res.bot_id}`);
      } else {
        nav('/');
      }
    } catch (ex: any) {
      const msg = ex.message || 'Could not create your workspace right now.';
      setErr(msg);
      if (msg.toLowerCase().includes('already belongs')) {
        setDuplicate(true);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[448px] p-8 flex flex-col gap-5 rounded-[14px]">
        <div className="flex items-center gap-2.5">
          <LogoMark size={28} />
          <span className="font-bold text-[17px] text-fg tracking-tight">SiteLM Cloud</span>
          <Badge tone="ok">14-day free trial</Badge>
        </div>

        <div>
          <h1 className="text-[21px] font-bold text-fg tracking-tight">Create your Cloud workspace</h1>
          <p className="text-xs text-fg-secondary mt-1">
            No credit card required. Start on a 14-day Pro or Agency trial.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Select starting plan">
          {[
            { id: 'pro', label: 'Pro ($29/mo)' },
            { id: 'agency', label: 'Agency ($99/mo, 25 bots)' },
            { id: 'sandbox', label: 'Sandbox ($0)' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={plan === opt.id}
              onClick={() => setPlan(opt.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                plan === opt.id
                  ? 'bg-accent-soft text-accent-text border-accent-border'
                  : 'bg-subtle text-fg-secondary border-border-subtle hover:text-fg'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="rounded-xl border border-accent-border bg-accent-soft p-3.5 text-xs text-fg space-y-1.5">
            <div className="font-semibold text-accent-text">Creating workspace and syncing your website</div>
            <div className="text-fg-secondary">Your first cited chatbot will open automatically in a few seconds.</div>
            <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-accent animate-pulse" />
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-3.5">
          <Input label="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Maya Lin" required />
          <Input label="Company or agency name" value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="Northstar Digital" required />
          <Input label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maya@northstar.dev" required />
          <Input label="Password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••••" required />
          {initialUrl && (
            <Input
              label="Website to sync first"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://sitelm.com/docs"
            />
          )}

          {err && (
            <div className="rounded-lg border border-danger bg-danger-bg px-3 py-2.5 text-xs text-danger space-y-1.5">
              <div className="flex items-start gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{err}</span>
              </div>
              {duplicate && (
                <Link to="/login" className="inline-block font-semibold underline">
                  Sign in to existing workspace
                </Link>
              )}
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
            {loading ? 'Creating workspace...' : 'Start 14-day free trial'}
          </Button>
        </form>

        <Link to="/login" className="text-center text-xs font-medium text-accent-text hover:underline">
          Already have a workspace? Sign in
        </Link>
      </Panel>
    </div>
  );
}

interface BillingSummary {
  workspace_id: string;
  tier: {
    id: string;
    display_name: string;
    price_monthly_usd: number;
    price_annual_usd: number;
    bots_cap: number;
    pages_cap: number;
    managed_messages_cap: number;
    white_label: boolean;
  };
  status: string;
  managed_messages_used: number;
  managed_messages_cap: number;
  bots_used: number;
  bots_cap: number;
  pages_used: number;
  pages_cap: number;
  byo_providers_count: number;
  white_label_enabled: boolean;
  trial_days_left: number;
  stripe_configured: boolean;
  stripe_mode: 'sandbox' | 'live' | 'unconfigured';
}

const PLAN_CARDS = [
  {
    id: 'pro',
    name: 'Cloud Pro',
    badge: 'Popular for SaaS',
    badgeTone: 'ok' as const,
    monthly: 29,
    annualTotal: 278,
    annualMonthly: 24,
    desc: '3 chatbots, 5,000 pages, white-label chat widget, automatic website & app syncing, 1 custom domain.',
    ctaMonthly: 'Subscribe with Stripe ($29/mo)',
    ctaAnnual: 'Subscribe with Stripe ($278/yr)',
  },
  {
    id: 'agency',
    name: 'Cloud Agency',
    badge: 'Best value',
    badgeTone: 'accent' as const,
    monthly: 99,
    annualTotal: 950,
    annualMonthly: 79,
    desc: '25 client workspaces, 50,000 pages, white-label client login portal (chat.youragency.com), 25 custom domains.',
    ctaMonthly: 'Upgrade to Agency ($99/mo)',
    ctaAnnual: 'Upgrade to Agency ($950/yr)',
    featured: true,
  },
  {
    id: 'business',
    name: 'Cloud Business',
    badge: '',
    badgeTone: 'neutral' as const,
    monthly: 249,
    annualTotal: 2388,
    annualMonthly: 199,
    desc: 'Unlimited chatbots, 200,000 pages, Single Sign-On (SSO), dedicated EU or US region, 99.9% uptime SLA.',
    ctaMonthly: 'Upgrade to Business',
    ctaAnnual: 'Upgrade to Business',
  },
];

export function CloudBillingPage({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  const [busyPlan, setBusyPlan] = useState('');
  const [banner, setBanner] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);

  const [migrationOpen, setMigrationOpen] = useState(false);
  const [migVendor, setMigVendor] = useState('');
  const [migUrl, setMigUrl] = useState('');
  const [migBusy, setMigBusy] = useState(false);

  const [downgradeOpen, setDowngradeOpen] = useState(false);
  const [downgradeBusy, setDowngradeBusy] = useState(false);

  const loadSummary = () => {
    api<BillingSummary>('/api/billing/summary')
      .then((d) => setSummary(d))
      .catch(() => {});
  };

  useEffect(() => {
    const checkout = params.get('checkout');
    const sessionId = params.get('session_id');
    if (checkout === 'success' && sessionId) {
      api<BillingSummary>('/api/billing/confirm-session', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId }),
      })
        .then((res) => {
          setSummary(res);
          setBanner({
            tone: 'ok',
            text: `${res.tier?.display_name || 'Cloud'} plan is now active. Full limits and white-label mode are unlocked.`,
          });
          setParams({}, { replace: true });
        })
        .catch((ex: any) => {
          setBanner({ tone: 'danger', text: ex.message || 'Could not confirm Stripe session.' });
          loadSummary();
        });
      return;
    }
    if (checkout === 'cancelled') {
      setBanner({ tone: 'warn', text: 'Stripe checkout cancelled. Your current plan was not changed.' });
      setParams({}, { replace: true });
    }
    loadSummary();
  }, []);

  async function startCheckout(planId: string) {
    setBusyPlan(planId);
    setBanner(null);
    try {
      const res = await api<{ checkout_url: string; livemode: boolean }>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId, interval }),
      });
      if (res.checkout_url) {
        window.location.href = res.checkout_url;
      }
    } catch (ex: any) {
      setBanner({
        tone: 'warn',
        text: ex.message || 'Could not open Stripe checkout.',
      });
    } finally {
      setBusyPlan('');
    }
  }

  async function submitMigration(e: React.FormEvent) {
    e.preventDefault();
    setMigBusy(true);
    try {
      await api('/api/billing/migration-request', {
        method: 'POST',
        body: JSON.stringify({
          current_vendor: migVendor.trim(),
          website_url: migUrl.trim(),
          plan_interest: interval === 'year' ? 'annual_agency' : 'monthly_pro',
        }),
      });
      setMigrationOpen(false);
      setMigVendor('');
      setMigUrl('');
      setBanner({
        tone: 'ok',
        text: '24-hour concierge migration request received. Our team will email you with your imported bots.',
      });
    } catch (ex: any) {
      setBanner({ tone: 'danger', text: ex.message || 'Could not send migration request.' });
    } finally {
      setMigBusy(false);
    }
  }

  async function confirmDowngrade() {
    setDowngradeBusy(true);
    try {
      const res = await api<BillingSummary>('/api/billing/downgrade', { method: 'POST' });
      setSummary(res);
      setDowngradeOpen(false);
      setBanner({
        tone: 'warn',
        text: 'Workspace moved to free Cloud Sandbox. Your synced pages are safe, and public widgets show Powered by SiteLM.',
      });
    } catch (ex: any) {
      setBanner({ tone: 'danger', text: ex.message || 'Could not downgrade workspace.' });
    } finally {
      setDowngradeBusy(false);
    }
  }

  const tierName = summary?.tier?.display_name || 'Cloud Pro';
  const statusLabel = summary?.status === 'trialing' ? ' (14-day free trial)' : '';
  const isPaidOrTrial = summary && (summary.tier.id !== 'sandbox' || summary.status === 'trialing');

  return (
    <AppShell
      user={user}
      title="Plans & billing"
      subtitle="Manage your SiteLM Cloud subscription, usage limits, and 24-hour concierge migration"
      actions={
        <div className="inline-flex items-center gap-1 rounded-lg bg-subtle border border-border-subtle p-1">
          <button
            type="button"
            onClick={() => setInterval('month')}
            className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
              interval === 'month' ? 'bg-surface text-fg border border-border-subtle font-semibold' : 'text-fg-secondary'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setInterval('year')}
            className={`px-3 py-1 rounded-md text-xs flex items-center gap-1.5 cursor-pointer ${
              interval === 'year' ? 'bg-surface text-fg border border-border-subtle font-semibold' : 'text-fg-secondary'
            }`}
          >
            <span>Annual</span>
            <Badge tone="ok">Save 20% + free migration</Badge>
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {banner && (
          <div
            className={`rounded-xl border px-4 py-3 text-[13px] flex items-center justify-between gap-3 ${
              banner.tone === 'ok'
                ? 'bg-ok-bg border-ok text-fg'
                : banner.tone === 'danger'
                ? 'bg-danger-bg border-danger text-fg'
                : 'bg-warn-bg border-warn text-fg'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {banner.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
              ) : (
                <AlertTriangle className={`w-4 h-4 shrink-0 ${banner.tone === 'danger' ? 'text-danger' : 'text-warn'}`} />
              )}
              <span>{banner.text}</span>
            </div>
            <button type="button" onClick={() => setBanner(null)} className="text-xs font-semibold hover:underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Current Plan & Usage Meters */}
        <Panel className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold text-fg">
                Current plan: {tierName}{statusLabel}
              </span>
              {summary?.status === 'trialing' && summary.trial_days_left > 0 && (
                <Badge tone="accent">{summary.trial_days_left} days remaining</Badge>
              )}
              {summary?.stripe_mode === 'sandbox' && (
                <Badge tone="warn">Stripe Sandbox Mode</Badge>
              )}
              {summary?.stripe_mode === 'live' && (
                <Badge tone="ok">Stripe Live</Badge>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">
                {(summary?.managed_messages_used ?? 0).toLocaleString()} of {(summary?.managed_messages_cap ?? 5000).toLocaleString()} monthly messages
              </Badge>
              <Badge tone="neutral">
                {summary?.bots_used ?? 0} of {summary?.bots_cap === 0 ? 'Unlimited' : summary?.bots_cap ?? 3} chatbots active
              </Badge>
              <Badge tone="neutral">
                {(summary?.pages_used ?? 0).toLocaleString()} of {(summary?.pages_cap ?? 5000).toLocaleString()} pages synced
              </Badge>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {summary && summary.byo_providers_count > 0 ? (
              <Badge tone="ok">Own AI key overflow enabled</Badge>
            ) : (
              <Link to="/settings/providers" className="text-xs font-semibold text-accent-text hover:underline">
                Connect own AI key
              </Link>
            )}
            {isPaidOrTrial && user.role === 'owner' && (
              <Button variant="ghost" size="sm" onClick={() => setDowngradeOpen(true)}>
                Downgrade to Sandbox
              </Button>
            )}
          </div>
        </Panel>

        {/* 3 Upgrade Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {PLAN_CARDS.map((card) => {
            const isCurrent = summary?.tier?.id === card.id && summary?.status === 'active';
            const displayPrice = interval === 'year' ? card.annualMonthly : card.monthly;
            const subNote =
              interval === 'year'
                ? `Billed $${card.annualTotal.toLocaleString()}/yr (or $${card.monthly}/mo monthly)`
                : `Or $${card.annualMonthly}/mo billed annually ($${card.annualTotal.toLocaleString()}/yr)`;
            return (
              <Panel
                key={card.id}
                className={`p-5 flex flex-col justify-between gap-4 ${
                  card.featured ? 'bg-accent-soft border-2 border-accent' : ''
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[16px] font-bold text-fg">{card.name}</h2>
                    {card.badge && <Badge tone={card.badgeTone}>{card.badge}</Badge>}
                  </div>
                  <div className="text-[28px] font-bold text-fg tnum tracking-tight">
                    ${displayPrice} <span className="text-sm font-medium text-fg-secondary">/ mo</span>
                  </div>
                  <p className="text-xs text-fg-muted tnum">{subNote}</p>
                  <p className="text-xs text-fg-secondary leading-relaxed">{card.desc}</p>
                </div>

                <Button
                  variant={card.featured ? 'primary' : 'secondary'}
                  size="lg"
                  disabled={busyPlan !== '' || isCurrent}
                  onClick={() => startCheckout(card.id)}
                  className="w-full"
                >
                  <CreditCard className="w-4 h-4" />
                  {isCurrent
                    ? 'Current active plan'
                    : busyPlan === card.id
                    ? 'Opening Stripe checkout...'
                    : interval === 'year'
                    ? card.ctaAnnual
                    : card.ctaMonthly}
                </Button>
              </Panel>
            );
          })}
        </div>

        {/* 24h Concierge Migration Banner */}
        <Panel className="p-5 bg-ok-bg border-ok flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="text-[14px] font-bold text-fg">
              Need us to migrate your chatbots from Chatbase, SiteGPT, or CustomGPT?
            </div>
            <p className="text-xs text-fg-secondary">
              Included free with Annual Pro and Annual Agency. Our team imports your pages, Q&amp;A answers, and custom portal domain within 24 hours.
            </p>
          </div>
          <Button variant="primary" onClick={() => setMigrationOpen(true)}>
            <Sparkles className="w-4 h-4" /> Request 24h migration
          </Button>
        </Panel>
      </div>

      {/* Migration Request Modal */}
      {migrationOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <Panel className="w-full max-w-[460px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-fg">Request 24-hour concierge migration</h3>
              <button type="button" onClick={() => setMigrationOpen(false)} className="text-fg-muted p-1 cursor-pointer" aria-label="Close modal">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-fg-secondary">
              Share your current chatbot vendor and website URL. We import your pages, Q&amp;A answers, and custom domain within 24 hours.
            </p>
            <form onSubmit={submitMigration} className="space-y-3">
              <Input
                label="Current chatbot vendor & bot count"
                value={migVendor}
                onChange={(e) => setMigVendor(e.target.value)}
                placeholder="Switching from SiteGPT Agency (18 client bots)"
                required
              />
              <Input
                label="Primary website or docs URL"
                value={migUrl}
                onChange={(e) => setMigUrl(e.target.value)}
                placeholder="https://sitelm.com/docs"
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setMigrationOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" disabled={migBusy}>
                  {migBusy ? 'Sending...' : 'Send migration request'}
                </Button>
              </div>
            </form>
          </Panel>
        </div>
      )}

      {/* Downgrade Confirmation Modal */}
      {downgradeOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <Panel className="w-full max-w-[440px] p-6 space-y-4">
            <Badge tone="warn">Confirm downgrade</Badge>
            <h3 className="text-[16px] font-bold text-fg">Downgrade workspace to free Sandbox?</h3>
            <p className="text-xs text-fg-secondary leading-relaxed">
              Your synced pages stay safe, extra bots pause, and your primary widget displays Powered by SiteLM.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setDowngradeOpen(false)}>Keep {tierName}</Button>
              <Button type="button" variant="danger" disabled={downgradeBusy} onClick={confirmDowngrade}>
                {downgradeBusy ? 'Downgrading...' : 'Downgrade to Sandbox'}
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </AppShell>
  );
}

interface TractionData {
  url_previews: number;
  trial_workspaces: number;
  live_widget_domains: number;
  checkout_clicks: number;
  paid_conversions: number;
  migration_leads_count: number;
  stripe_mode?: string;
  widget_domains: Array<{ domain: string; bot_slug: string; hits: number; last_seen_at: string }>;
  leads: Array<{ id: number; email: string; current_vendor: string; website_url: string; plan_interest: string; status: string; created_at: string }>;
}

export function CloudTractionPage({ user }: { user: User }) {
  const [data, setData] = useState<TractionData | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  const load = () => {
    setErr('');
    api<TractionData>('/api/cloud/traction')
      .then(setData)
      .catch((ex: any) => setErr(ex.message || 'Founder access required.'));
  };

  useEffect(() => {
    load();
  }, []);

  const copyTemplate = () => {
    navigator.clipboard?.writeText('https://sitelm.com/try?url=https://sitelm.com/docs');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <AppShell
      user={user}
      title="14-day traction scorecard"
      subtitle="Owner-only funnel signals across homepage URL tests, Cloud trial signups, live website installs, and checkout intent"
      actions={
        <div className="flex items-center gap-2">
          <Badge tone="accent">Founder decision gates</Badge>
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
        </div>
      }
    >
      {err ? (
        <Panel className="p-6 max-w-lg space-y-2">
          <Badge tone="danger">Restricted view</Badge>
          <h2 className="text-[16px] font-bold text-fg">Founder access required</h2>
          <p className="text-xs text-fg-secondary">{err}</p>
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Panel className="p-5 space-y-2">
              <div className="text-xs font-semibold text-fg-secondary">1. Homepage URL previews run</div>
              <div className="text-[30px] font-bold text-fg tnum">{data?.url_previews ?? 0}</div>
              <Badge tone={(data?.url_previews ?? 0) >= 20 ? 'ok' : 'neutral'}>Decision gate: 15%+ of visitors</Badge>
            </Panel>
            <Panel className="p-5 space-y-2">
              <div className="text-xs font-semibold text-fg-secondary">2. Cloud trial workspaces created</div>
              <div className="text-[30px] font-bold text-fg tnum">{data?.trial_workspaces ?? 0}</div>
              <Badge tone={(data?.trial_workspaces ?? 0) >= 5 ? 'ok' : 'neutral'}>Decision gate: 5%+ of testers</Badge>
            </Panel>
            <Panel className="p-5 space-y-2">
              <div className="text-xs font-semibold text-fg-secondary">3. Live websites with chat widget</div>
              <div className="text-[30px] font-bold text-fg tnum">{data?.live_widget_domains ?? 0} sites</div>
              <Badge tone={(data?.live_widget_domains ?? 0) >= 3 ? 'ok' : 'neutral'}>Decision gate: 3+ external sites</Badge>
            </Panel>
            <Panel className="p-5 space-y-2">
              <div className="text-xs font-semibold text-fg-secondary">4. Checkout clicks &amp; migration leads</div>
              <div className="text-[24px] font-bold text-fg tnum leading-tight">
                {data?.migration_leads_count ?? 0} leads, {data?.paid_conversions ?? 0} paid
              </div>
              <Badge tone={(data?.paid_conversions ?? 0) >= 2 ? 'ok' : 'accent'}>
                Decision gate: 2+ paying buyers ({data?.checkout_clicks ?? 0} clicks)
              </Badge>
            </Panel>
          </div>

          <Panel className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-fg flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-accent-text" />
                Recent 24-hour concierge migration &amp; agency leads
              </h2>
              <Badge tone="neutral">{data?.leads?.length ?? 0} total</Badge>
            </div>

            {(!data?.leads || data.leads.length === 0) ? (
              <div className="rounded-xl border border-dashed border-border bg-canvas p-6 space-y-3">
                <Badge tone="neutral">Day 1 zero-data state</Badge>
                <div className="text-sm font-bold text-fg">No migration requests or live widget installs yet</div>
                <p className="text-xs text-fg-secondary max-w-xl">
                  Send a personalized sitelm.com/try?url=... preview link to your first 10 target agencies to record live funnel signals.
                </p>
                <Button variant="secondary" size="sm" onClick={copyTemplate}>
                  <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied template link' : 'Copy preview link template'}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {data.leads.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-lg border border-border-subtle bg-canvas px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-semibold text-fg">{l.email}</span>
                    <span className="text-fg-secondary">{l.current_vendor || 'General Cloud inquiry'}</span>
                    <span className="text-accent-text">{l.website_url || '—'}</span>
                    <Badge tone="ok">{l.plan_interest.replace('_', ' ')}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {data?.widget_domains && data.widget_domains.length > 0 && (
            <Panel className="p-5 space-y-3">
              <h2 className="text-sm font-bold text-fg flex items-center gap-2">
                <Globe className="w-4 h-4 text-accent-text" />
                External websites loading widget.js
              </h2>
              <div className="space-y-2">
                {data.widget_domains.map((wd) => (
                  <div
                    key={`${wd.domain}-${wd.bot_slug}`}
                    className="rounded-lg border border-border-subtle bg-canvas px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-semibold text-fg">{wd.domain}</span>
                    <span className="text-fg-secondary">bot: {wd.bot_slug}</span>
                    <Badge tone="neutral">{wd.hits} loads</Badge>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </AppShell>
  );
}
