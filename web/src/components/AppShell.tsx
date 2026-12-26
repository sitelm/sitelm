import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Bot,
  ChevronDown,
  Cpu,
  CreditCard,
  FlaskConical,
  Inbox,
  LayoutGrid,
  Menu,
  Palette,
  Server,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { useCapabilities } from '../lib/capabilities';
import { getExtensionNavItems } from '../lib/extensions';
import { LogoMark } from './ui';

export interface User {
  id: string;
  workspace_id: string;
  name: string;
  email: string;
  role: string;
  theme: string;
}

export interface BotSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  escalated?: number;
}

export function AppShell({
  user,
  botId,
  title,
  subtitle,
  actions,
  children,
  fullBleed = false,
}: {
  user: User;
  botId?: string;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const loc = useLocation();
  const nav = useNavigate();
  const capabilities = useCapabilities();
  const extNavItems = getExtensionNavItems();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bots, setBots] = useState<BotSummary[]>([]);

  useEffect(() => {
    api<{ bots: BotSummary[] }>('/api/bots')
      .then((d) => setBots(d.bots || []))
      .catch(() => {});
  }, [botId]);

  const currentBot = bots.find((b) => b.id === botId) || bots[0];
  const escalatedCount = currentBot?.escalated ?? 0;

  const botLinks = botId
    ? [
        { label: 'Overview', to: `/bots/${botId}`, icon: LayoutGrid },
        { label: 'Knowledge', to: `/bots/${botId}/sources`, icon: BookOpen },
        { label: 'Live inbox', to: `/bots/${botId}/inbox`, icon: Inbox, badge: escalatedCount > 0 ? escalatedCount : undefined },
        { label: 'Answer tester', to: `/bots/${botId}/playground`, icon: FlaskConical },
        { label: 'Evals', to: `/bots/${botId}/evals`, icon: ShieldCheck },
        { label: 'Analytics', to: `/bots/${botId}/analytics`, icon: BarChart3 },
        { label: 'Appearance', to: `/bots/${botId}/appearance`, icon: Palette },
        { label: 'Install & share', to: `/bots/${botId}/install`, icon: Share2 },
        { label: 'Leads', to: `/bots/${botId}/leads`, icon: Users },
        { label: 'Actions & channels', to: `/bots/${botId}/actions`, icon: Zap },
        { label: 'Bot settings', to: `/bots/${botId}/settings`, icon: SlidersHorizontal },
      ]
    : [];

  const workspaceLinks = [
    { label: 'All chatbots', to: '/', icon: Bot },
    { label: 'AI providers', to: '/settings/providers', icon: Cpu },
    ...(capabilities.billing ? [{ label: 'Plans & billing', to: '/settings/billing', icon: CreditCard }] : []),
    { label: 'Team & roles', to: '/settings/team', icon: UserPlus },
    ...(capabilities.edition === 'oss' ? [{ label: 'System & backups', to: '/settings/system', icon: Server }] : []),
    ...(capabilities.platform_admin ? [{ label: 'Traction scorecard', to: '/settings/traction', icon: BarChart3 }] : []),
    ...extNavItems,
  ];

  const isActive = (to: string) => {
    if (to === '/') return loc.pathname === '/';
    if (botId && to === `/bots/${botId}`) return loc.pathname === to;
    return loc.pathname === to || loc.pathname.startsWith(to + '/');
  };

  const initials = user.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const navContent = (
    <div className="flex flex-col justify-between h-full px-3 py-3.5 bg-sidebar border-r border-border-subtle">
      <div className="flex flex-col gap-0.5 overflow-y-auto">
        <div className="flex items-center justify-between px-2 pb-3">
          <Link to="/" className="flex items-center gap-2.5" onClick={() => setDrawerOpen(false)}>
            <LogoMark size={24} />
            <span className="font-bold text-[15px] text-fg tracking-tight">SiteLM</span>
            <span className="text-[10px] font-semibold bg-subtle text-fg-secondary border border-border-subtle rounded px-1.5 py-0.5">
              {capabilities.edition === 'cloud' ? 'Cloud' : 'OSS'}
            </span>
          </Link>
          <button onClick={() => setDrawerOpen(false)} className="md:hidden text-fg-muted p-1" aria-label="Close navigation">
            <X className="w-4 h-4" />
          </button>
        </div>

        {botId && bots.length > 0 && (
          <div className="relative mb-2">
            <select
              value={botId}
              onChange={(e) => {
                setDrawerOpen(false);
                nav(`/bots/${e.target.value}`);
              }}
              aria-label="Switch chatbot"
              className="w-full appearance-none rounded-lg border border-border bg-surface pl-7 pr-8 py-1.5 text-[13px] font-semibold text-fg cursor-pointer"
            >
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <span className={`w-2 h-2 rounded-full absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${currentBot?.status === 'paused' ? 'bg-warn' : 'bg-ok'}`} />
            <ChevronDown className="w-3.5 h-3.5 text-fg-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        )}

        {botLinks.map((item) => {
          const Icon = item.icon;
          const act = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setDrawerOpen(false)}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] text-[13px] transition-colors ${
                act ? 'bg-accent-soft text-accent-text font-semibold' : 'text-fg-secondary font-medium hover:bg-subtle hover:text-fg'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-[15px] h-[15px] shrink-0 ${act ? 'text-accent-text' : 'text-fg-muted'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className="bg-danger-bg text-danger text-[11px] font-semibold px-1.5 py-0.5 rounded-md tnum">{item.badge}</span>
              )}
            </Link>
          );
        })}

        {botLinks.length > 0 && <div className="my-2 border-t border-border-subtle" />}

        {workspaceLinks.map((item) => {
          const Icon = item.icon;
          const act = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setDrawerOpen(false)}
              className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-[7px] text-[13px] transition-colors ${
                act ? 'bg-accent-soft text-accent-text font-semibold' : 'text-fg-secondary font-medium hover:bg-subtle hover:text-fg'
              }`}
            >
              <Icon className={`w-[15px] h-[15px] shrink-0 ${act ? 'text-accent-text' : 'text-fg-muted'}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 pt-2 border-t border-border-subtle">
        {capabilities.edition === 'cloud' && capabilities.plan && (
          <div className="mx-1 rounded-lg bg-accent-soft border border-accent-border px-2.5 py-2 text-[11px] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold text-accent-text truncate">{capabilities.plan.name} plan</div>
              {capabilities.plan.messages_cap ? (
                <div className="text-fg-secondary tnum">
                  {(capabilities.plan.messages_used ?? 0).toLocaleString()} / {capabilities.plan.messages_cap.toLocaleString()} msgs
                </div>
              ) : null}
            </div>
            {capabilities.plan.upgrade_url && (
              <Link to={capabilities.plan.upgrade_url} className="font-semibold text-accent-text hover:underline shrink-0">
                Upgrade
              </Link>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 px-2 text-[11px] text-fg-muted">
          <span className="w-1.5 h-1.5 rounded-full bg-ok" />
          <span>All systems operational</span>
        </div>
        <Link
          to="/settings/account"
          onClick={() => setDrawerOpen(false)}
          className={`flex items-center gap-2.5 px-2 py-1.5 rounded-lg transition-colors ${
            loc.pathname === '/settings/account' ? 'bg-accent-soft' : 'hover:bg-subtle'
          }`}
        >
          <span className={`w-7 h-7 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
            loc.pathname === '/settings/account' ? 'bg-accent text-white' : 'bg-accent-soft text-accent-text'
          }`}>
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-fg truncate">{user.name}</span>
            <span className="block text-[11px] text-fg-muted capitalize">{user.role}</span>
          </span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas text-fg">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-[232px] shrink-0 h-screen sticky top-0">{navContent}</aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-[280px] h-full">{navContent}</div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="bg-surface border-b border-border-subtle px-4 md:px-7 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setDrawerOpen(true)} className="md:hidden p-2 -ml-2 rounded-lg text-fg-secondary hover:bg-subtle" aria-label="Open menu">
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg md:text-xl font-bold text-fg tracking-tight truncate">{title}</h1>
              <p className="text-xs md:text-[13px] text-fg-secondary truncate">{subtitle}</p>
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
        </header>
        <main className={fullBleed ? 'flex-1 min-h-0 flex flex-col' : 'flex-1 p-4 md:p-6 max-w-[1440px] w-full'}>
          {children}
        </main>
      </div>
    </div>
  );
}
