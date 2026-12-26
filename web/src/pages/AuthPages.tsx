import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { useCapabilities } from '../lib/capabilities';
import { Badge, Button, Input, LogoMark, Panel } from '../components/ui';

function AuthBrand() {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={28} />
      <span className="font-bold text-[17px] text-fg tracking-tight">SiteLM</span>
    </div>
  );
}

export function LoginPage({ onAuthed }: { onAuthed: (u: any) => void }) {
  const nav = useNavigate();
  const capabilities = useCapabilities();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setLoading(true);
    try {
      const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      onAuthed(res.user);
      nav('/');
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[420px] p-8 flex flex-col gap-5 rounded-[14px]">
        <AuthBrand />
        <div>
          <h1 className="text-xl font-bold text-fg tracking-tight">Sign in to your workspace</h1>
          <p className="text-xs text-fg-secondary mt-1">
            {capabilities.edition === 'cloud' ? 'SiteLM Cloud workspace' : 'Self-hosted SiteLM instance'}
          </p>
        </div>
        {capabilities.oauth.length > 0 && (
          <div className="flex flex-col gap-2">
            {capabilities.oauth.map((provider) => (
              <a
                key={provider}
                href={`/api/oauth/${encodeURIComponent(provider)}`}
                className="h-10 w-full rounded-lg border border-border bg-surface hover:bg-subtle text-[13px] font-semibold text-fg flex items-center justify-center transition-colors"
              >
                Continue with {provider.charAt(0).toUpperCase() + provider.slice(1)}
              </a>
            ))}
            <div className="relative py-1 text-center text-[11px] text-fg-muted">
              <span className="bg-surface px-2 relative z-10">or sign in with email</span>
              <span className="absolute inset-x-0 top-1/2 border-t border-border-subtle" />
            </div>
          </div>
        )}
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••••" required />
          {err && <p className="text-xs font-medium text-danger bg-danger-bg rounded-lg px-3 py-2">{err}</p>}
          <Button type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>
        <div className="flex items-center justify-between text-xs">
          <Link to="/forgot-password" className="text-accent-text font-medium hover:underline">Forgot password?</Link>
          {capabilities.public_signup ? (
            <Link to="/signup" className="text-accent-text font-medium hover:underline">New here? Create a workspace</Link>
          ) : (
            <span className="text-fg-muted">CLI: sitelm reset-password</span>
          )}
        </div>
      </Panel>
    </div>
  );
}

export function SetupWizardPage({ onAuthed }: { onAuthed: (u: any) => void }) {
  const nav = useNavigate();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [provKind, setProvKind] = useState<'openai' | 'ollama'>('openai');
  const [apiKey, setApiKey] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [err, setErr] = useState('');

  async function finishStep1(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const res = await api('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, workspace_name: workspace }),
      });
      onAuthed(res.user);
      setStep(2);
    } catch (ex: any) {
      setErr(ex.message);
    }
  }

  async function finishStep2(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await api('/api/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: provKind === 'ollama' ? 'Ollama (Local)' : 'OpenAI',
          kind: provKind,
          base_url: provKind === 'ollama' ? 'http://localhost:11434/v1' : 'https://api.openai.com/v1',
          api_key: apiKey,
          chat_models: provKind === 'ollama' ? ['qwen3:8b'] : ['gpt-4.1-mini'],
          embedding_models: provKind === 'ollama' ? ['nomic-embed-text'] : ['text-embedding-3-small'],
        }),
      });
      setStep(3);
    } catch (ex: any) {
      setErr(ex.message);
    }
  }

  async function finishStep3(e: React.FormEvent) {
    e.preventDefault();
    if (siteUrl.trim()) {
      const bot = await api<{ id: string }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({ name: 'Docs Assistant', slug: 'docs-assistant' }),
      });
      await api(`/api/bots/${bot.id}/sources`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'website', title: siteUrl, uri: siteUrl }),
      });
      nav(`/bots/${bot.id}`);
      return;
    }
    nav('/');
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[620px] p-8 flex flex-col gap-5 rounded-[14px]">
        <div className="flex items-center justify-between">
          <AuthBrand />
          <Badge tone="accent">First-run setup</Badge>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {['1. Admin account', '2. AI provider', '3. First crawl'].map((lbl, idx) => (
            <div key={lbl} className={`rounded-lg px-3 py-2 text-xs font-semibold border ${step === idx + 1 ? 'bg-accent-soft text-accent-text border-accent-border' : 'bg-subtle text-fg-secondary border-transparent'}`}>
              {lbl}
            </div>
          ))}
        </div>

        {step === 1 && (
          <form onSubmit={finishStep1} className="flex flex-col gap-4">
            <div>
              <h1 className="text-[22px] font-bold text-fg tracking-tight">Create your workspace owner account</h1>
              <p className="text-[13px] text-fg-secondary mt-1">Your SiteLM server is ready. Create an owner login to secure this workspace.</p>
            </div>
            <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} helper="At least 8 characters. Encrypted before storage." required />
            <Input label="Workspace name" value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="SiteLM Docs" required />
            {err && <p className="text-xs font-medium text-danger">{err}</p>}
            <div className="flex justify-end"><Button type="submit" variant="primary" size="lg">Create owner account</Button></div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={finishStep2} className="flex flex-col gap-4">
            <div>
              <h1 className="text-[22px] font-bold text-fg tracking-tight">Connect an AI provider or local Ollama</h1>
              <p className="text-[13px] text-fg-secondary mt-1">Bring your own API key or run completely local and free with Ollama.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(['openai', 'ollama'] as const).map((k) => (
                <button type="button" key={k} onClick={() => setProvKind(k)} className={`p-3 rounded-lg border text-left cursor-pointer ${provKind === k ? 'bg-accent-soft border-accent text-accent-text' : 'bg-canvas border-border text-fg'}`}>
                  <div className="font-semibold text-[13px]">{k === 'openai' ? 'OpenAI' : 'Ollama (Local)'}</div>
                  <div className="text-xs text-fg-secondary">{k === 'openai' ? 'GPT-4.1-mini + embeddings' : 'Free, private, air-gapped'}</div>
                </button>
              ))}
            </div>
            {provKind === 'openai' && <Input label="API key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-proj-..." helper="Encrypted at rest in your workspace vault." />}
            <div className="flex items-center justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep(3)}>Skip for now</Button>
              <Button type="submit" variant="primary" size="lg">Save and continue</Button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={finishStep3} className="flex flex-col gap-4">
            <div>
              <h1 className="text-[22px] font-bold text-fg tracking-tight">Index your first website</h1>
              <p className="text-[13px] text-fg-secondary mt-1">Paste a documentation URL or sitemap to launch your first chatbot.</p>
            </div>
            <Input label="Website URL" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="https://docs.example.com" />
            <div className="flex items-center justify-between">
              <Button type="button" variant="ghost" onClick={() => nav('/')}>Open dashboard</Button>
              <Button type="submit" variant="primary" size="lg"><Check className="w-4 h-4" /> Start crawl</Button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
    setMsg(res.message);
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[420px] p-8 flex flex-col gap-4 rounded-[14px]">
        <AuthBrand />
        <h1 className="text-lg font-bold text-fg">Reset your password</h1>
        <p className="text-[13px] text-fg-secondary">Enter your workspace email. Without SMTP, use the CLI command below.</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Button type="submit" variant="primary" size="lg">Send reset link</Button>
        </form>
        {msg && <div className="bg-ok-bg text-ok text-xs font-medium rounded-lg p-3 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}</div>}
        <pre className="bg-code text-slate-200 rounded-lg p-3 text-[11px] font-mono overflow-x-auto">sitelm reset-password admin@example.com newpass</pre>
        <Link to="/login" className="text-center text-xs font-semibold text-accent-text hover:underline">Back to sign in</Link>
      </Panel>
    </div>
  );
}

export function ResetPasswordPage() {
  const nav = useNavigate();
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      nav('/login');
    } catch (ex: any) {
      setErr(ex.message);
    }
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[420px] p-8 flex flex-col gap-4 rounded-[14px]">
        <AuthBrand />
        <h1 className="text-lg font-bold text-fg">Choose a new password</h1>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input label="Reset token" value={token} onChange={(e) => setToken(e.target.value)} required />
          <Input label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {err && <p className="text-xs text-danger">{err}</p>}
          <Button type="submit" variant="primary" size="lg">Update password</Button>
        </form>
      </Panel>
    </div>
  );
}

export function AcceptInvitePage({ onAuthed }: { onAuthed: (u: any) => void }) {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api('/api/auth/accept-invite', { method: 'POST', body: JSON.stringify({ token, name, password }) });
      onAuthed(res.user);
      nav('/');
    } catch (ex: any) {
      setErr(ex.message);
    }
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <Panel className="w-full max-w-[420px] p-8 flex flex-col gap-4 rounded-[14px]">
        <AuthBrand />
        <h1 className="text-lg font-bold text-fg">Join workspace</h1>
        <p className="text-[13px] text-fg-secondary">Set up your account to accept this team invitation.</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Create password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {err && <p className="text-xs text-danger">{err}</p>}
          <Button type="submit" variant="primary" size="lg">Accept invite and join</Button>
        </form>
      </Panel>
    </div>
  );
}
