import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api, applyTheme } from './lib/api';
import { CapabilitiesProvider } from './lib/capabilities';
import { getExtensionRoutes } from './lib/extensions';
import { User } from './components/AppShell';
import { AcceptInvitePage, ForgotPasswordPage, LoginPage, ResetPasswordPage, SetupWizardPage } from './pages/AuthPages';
import { PublicChatPage } from './pages/PublicChatPage';
import { ChatbotsPage } from './pages/ChatbotsPage';
import { BotOverviewPage } from './pages/BotOverviewPage';
import { CrawledPagesPage, KnowledgeBasePage, QAManagerPage } from './pages/KnowledgePages';
import { InboxPage } from './pages/InboxPage';
import { EvalsPage, PlaygroundPage } from './pages/PlaygroundEvalsPages';
import { AnalyticsPage, LeadsPage } from './pages/AnalyticsLeadsPages';
import { AppearancePage, InstallPage } from './pages/AppearanceInstallPages';
import { ActionsPage, ToolsWebhooksPage } from './pages/ActionsToolsPages';
import { BotSettingsPage } from './pages/BotSettingsPage';
import { AccountPage, ProvidersPage, SystemPage, TeamPage } from './pages/WorkspaceAdminPages';
import { CloudBillingPage, CloudTractionPage, PublicSignupPage } from './pages/CloudPages';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<{ needs_setup: boolean }>('/api/auth/status')
      .then(async (st) => {
        setNeedsSetup(st.needs_setup);
        if (!st.needs_setup) {
          try {
            const me = await api<{ user: User }>('/api/auth/me');
            setUser(me.user);
            if (!localStorage.getItem('sitelm_theme') && me.user.theme) {
              applyTheme(me.user.theme);
            }
          } catch {
            setUser(null);
          }
        }
      })
      .finally(() => setReady(true));
  }, []);

  if (!ready) {
    return <div className="min-h-screen bg-canvas flex items-center justify-center text-sm text-fg-muted">Loading SiteLM...</div>;
  }

  const guard = (el: React.ReactElement) => {
    if (needsSetup) return <Navigate to="/setup" replace />;
    if (!user) return <Navigate to="/login" replace />;
    return el;
  };

  const extRoutes = getExtensionRoutes();

  return (
    <CapabilitiesProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Hosted Chat */}
          <Route path="/chat/:slug" element={<PublicChatPage />} />

          {/* Auth */}
          <Route path="/setup" element={user ? <Navigate to="/" replace /> : <SetupWizardPage onAuthed={(u) => { setNeedsSetup(false); setUser(u); }} />} />
          <Route path="/signup" element={user ? <Navigate to="/" replace /> : <PublicSignupPage onAuthed={(u) => { setNeedsSetup(false); setUser(u); }} />} />
          <Route path="/login" element={needsSetup ? <Navigate to="/setup" replace /> : user ? <Navigate to="/" replace /> : <LoginPage onAuthed={setUser} />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
          <Route path="/invite/:token" element={<AcceptInvitePage onAuthed={(u) => { setNeedsSetup(false); setUser(u); }} />} />

          {/* Workspace Routes */}
          <Route path="/" element={guard(<ChatbotsPage user={user!} />)} />
          <Route path="/settings/providers" element={guard(<ProvidersPage user={user!} />)} />
          <Route path="/settings/billing" element={guard(<CloudBillingPage user={user!} />)} />
          <Route path="/settings/traction" element={guard(<CloudTractionPage user={user!} />)} />
          <Route path="/settings/team" element={guard(<TeamPage user={user!} />)} />
          <Route path="/settings/system" element={guard(<SystemPage user={user!} />)} />
          <Route path="/settings/account" element={guard(<AccountPage user={user!} onUserUpdate={setUser} />)} />

          {/* Bot Routes */}
          <Route path="/bots/:id" element={guard(<BotOverviewPage user={user!} />)} />
          <Route path="/bots/:id/sources" element={guard(<KnowledgeBasePage user={user!} />)} />
          <Route path="/bots/:id/sources/:sourceId" element={guard(<CrawledPagesPage user={user!} />)} />
          <Route path="/bots/:id/qa" element={guard(<QAManagerPage user={user!} />)} />
          <Route path="/bots/:id/inbox" element={guard(<InboxPage user={user!} />)} />
          <Route path="/bots/:id/playground" element={guard(<PlaygroundPage user={user!} />)} />
          <Route path="/bots/:id/evals" element={guard(<EvalsPage user={user!} />)} />
          <Route path="/bots/:id/analytics" element={guard(<AnalyticsPage user={user!} />)} />
          <Route path="/bots/:id/appearance" element={guard(<AppearancePage user={user!} />)} />
          <Route path="/bots/:id/install" element={guard(<InstallPage user={user!} />)} />
          <Route path="/bots/:id/leads" element={guard(<LeadsPage user={user!} />)} />
          <Route path="/bots/:id/actions" element={guard(<ActionsPage user={user!} />)} />
          <Route path="/bots/:id/actions/tools" element={guard(<ToolsWebhooksPage user={user!} />)} />
          <Route path="/bots/:id/settings" element={guard(<BotSettingsPage user={user!} />)} />

          {/* Extension Routes (Cloud wrapper) */}
          {extRoutes.map((rt) => (
            <Route
              key={rt.path}
              path={rt.path}
              element={rt.protected ? guard(rt.element) : rt.element}
            />
          ))}

          <Route path="*" element={<Navigate to={user ? '/' : needsSetup ? '/setup' : '/login'} replace />} />
        </Routes>
      </BrowserRouter>
    </CapabilitiesProvider>
  );
}
export default App;
