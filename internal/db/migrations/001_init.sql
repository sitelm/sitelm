CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'agent')),
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    last_active_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS password_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('admin', 'agent')),
    token_hash TEXT NOT NULL UNIQUE,
    invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    accepted_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_providers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('openai', 'ollama', 'anthropic', 'gemini', 'openai_compatible')),
    base_url TEXT NOT NULL,
    api_key_enc TEXT NOT NULL DEFAULT '',
    chat_models JSONB NOT NULL DEFAULT '[]'::jsonb,
    embedding_models JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_default BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'configured',
    last_latency_ms INT,
    last_checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chatbots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
    chat_provider_id UUID REFERENCES ai_providers(id) ON DELETE SET NULL,
    chat_model TEXT NOT NULL DEFAULT 'gpt-4.1-mini',
    embedding_provider_id UUID REFERENCES ai_providers(id) ON DELETE SET NULL,
    embedding_model TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    embedding_dim INT NOT NULL DEFAULT 1536,
    system_prompt TEXT NOT NULL DEFAULT 'You are a helpful documentation and support assistant. Answer concisely using only the provided context. Always cite sources with [1], [2] markers. If the answer is not in the context, state clearly that you could not find it and offer human support.',
    temperature DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    strict_grounding BOOLEAN NOT NULL DEFAULT true,
    confidence_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    sync_schedule TEXT NOT NULL DEFAULT 'daily' CHECK (sync_schedule IN ('manual', 'daily', 'weekly')),
    allowed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
    appearance JSONB NOT NULL DEFAULT '{
        "displayTitle": "Support Assistant",
        "welcomeMessage": "Ask anything about setup, billing, or APIs.",
        "brandColor": "#1D4ED8",
        "starterPrompts": ["How do I get started?", "Pricing limits", "API authentication"],
        "showCitations": true,
        "allowHumanHandoff": true,
        "whiteLabel": true,
        "position": "bottom-right",
        "theme": "auto"
    }'::jsonb,
    lead_config JSONB NOT NULL DEFAULT '{
        "enabled": true,
        "trigger": "on_escalation",
        "requireEmail": true,
        "webhookForward": true
    }'::jsonb,
    reindex_status TEXT NOT NULL DEFAULT 'idle',
    reindex_progress INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chatbots_workspace ON chatbots(workspace_id);

CREATE TABLE IF NOT EXISTS sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('website', 'sitemap', 'llms_txt', 'file', 'text', 'qa')),
    title TEXT NOT NULL,
    uri TEXT NOT NULL DEFAULT '',
    sync_schedule TEXT NOT NULL DEFAULT 'daily' CHECK (sync_schedule IN ('manual', 'daily', 'weekly')),
    exclude_patterns JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'syncing', 'indexed', 'partial', 'failed')),
    page_count INT NOT NULL DEFAULT 0,
    chunk_count INT NOT NULL DEFAULT 0,
    added_count INT NOT NULL DEFAULT 0,
    modified_count INT NOT NULL DEFAULT 0,
    skipped_count INT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sources_chatbot ON sources(chatbot_id);

CREATE TABLE IF NOT EXISTS source_pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    markdown TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL DEFAULT '',
    etag TEXT NOT NULL DEFAULT '',
    http_status INT NOT NULL DEFAULT 200,
    diff_state TEXT NOT NULL DEFAULT 'new' CHECK (diff_state IN ('new', 'modified', 'unchanged', 'excluded', 'blocked')),
    included BOOLEAN NOT NULL DEFAULT true,
    chunk_count INT NOT NULL DEFAULT 0,
    last_error TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(source_id, url)
);
CREATE INDEX IF NOT EXISTS idx_source_pages_source ON source_pages(source_id);
CREATE INDEX IF NOT EXISTS idx_source_pages_chatbot_inc ON source_pages(chatbot_id, included);

CREATE TABLE IF NOT EXISTS chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    page_id UUID NOT NULL REFERENCES source_pages(id) ON DELETE CASCADE,
    chunk_index INT NOT NULL DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    token_count INT NOT NULL DEFAULT 0,
    embedding vector,
    embedding_dim INT NOT NULL DEFAULT 0,
    search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') || ' ' || content)) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chunks_chatbot ON chunks(chatbot_id);
CREATE INDEX IF NOT EXISTS idx_chunks_page ON chunks(page_id);
CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON chunks USING GIN(search_tsv);
CREATE INDEX IF NOT EXISTS idx_chunks_emb_1536 ON chunks USING hnsw ((embedding::vector(1536)) vector_cosine_ops) WHERE embedding_dim = 1536;
CREATE INDEX IF NOT EXISTS idx_chunks_emb_768 ON chunks USING hnsw ((embedding::vector(768)) vector_cosine_ops) WHERE embedding_dim = 768;

CREATE TABLE IF NOT EXISTS qa_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    hits INT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT true,
    embedding vector,
    embedding_dim INT NOT NULL DEFAULT 0,
    search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', question || ' ' || answer)) STORED,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_qa_chatbot ON qa_entries(chatbot_id);
CREATE INDEX IF NOT EXISTS idx_qa_tsv ON qa_entries USING GIN(search_tsv);

CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    channel TEXT NOT NULL DEFAULT 'widget' CHECK (channel IN ('widget', 'hosted', 'inline', 'api', 'telegram')),
    mode TEXT NOT NULL DEFAULT 'ai' CHECK (mode IN ('ai', 'human')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'escalated', 'resolved')),
    visitor_name TEXT NOT NULL DEFAULT '',
    visitor_email TEXT NOT NULL DEFAULT '',
    page_url TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    last_confidence DOUBLE PRECISION,
    escalation_reason TEXT NOT NULL DEFAULT '',
    assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_conv_chatbot_status ON conversations(chatbot_id, status, last_message_at DESC);

CREATE TABLE IF NOT EXISTS messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'agent', 'system')),
    content TEXT NOT NULL,
    citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    rag_trace JSONB NOT NULL DEFAULT '{}'::jsonb,
    feedback TEXT CHECK (feedback IN ('up', 'down')),
    feedback_reviewed BOOLEAN NOT NULL DEFAULT false,
    prompt_tokens INT NOT NULL DEFAULT 0,
    completion_tokens INT NOT NULL DEFAULT 0,
    latency_ms INT NOT NULL DEFAULT 0,
    cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    provider_name TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_bot_created ON messages(chatbot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL,
    page_url TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'escalated', 'followed_up')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leads_chatbot ON leads(chatbot_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tools (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'http' CHECK (kind IN ('http', 'mcp')),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL DEFAULT 'GET',
    endpoint_url TEXT NOT NULL,
    auth_header_enc TEXT NOT NULL DEFAULT '',
    input_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT true,
    last_test_status TEXT NOT NULL DEFAULT '',
    last_tested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    secret_enc TEXT NOT NULL,
    events JSONB NOT NULL DEFAULT '["lead.captured","conversation.escalated","source.sync_completed","message.downvoted"]'::jsonb,
    enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    webhook_id UUID REFERENCES webhooks(id) ON DELETE SET NULL,
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    endpoint_url TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    http_status INT NOT NULL DEFAULT 0,
    duration_ms INT NOT NULL DEFAULT 0,
    attempt INT NOT NULL DEFAULT 1,
    response_excerpt TEXT NOT NULL DEFAULT '',
    delivered_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wh_deliv_bot ON webhook_deliveries(chatbot_id, delivered_at DESC);

CREATE TABLE IF NOT EXISTS eval_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    expected_answer TEXT NOT NULL DEFAULT '',
    expected_source TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS eval_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chatbot_id UUID NOT NULL REFERENCES chatbots(id) ON DELETE CASCADE,
    model_a TEXT NOT NULL,
    model_b TEXT NOT NULL DEFAULT '',
    pass_rate_a DOUBLE PRECISION NOT NULL DEFAULT 0,
    pass_rate_b DOUBLE PRECISION NOT NULL DEFAULT 0,
    citation_match_a DOUBLE PRECISION NOT NULL DEFAULT 0,
    citation_match_b DOUBLE PRECISION NOT NULL DEFAULT 0,
    latency_ms_a INT NOT NULL DEFAULT 0,
    latency_ms_b INT NOT NULL DEFAULT 0,
    cost_a DOUBLE PRECISION NOT NULL DEFAULT 0,
    cost_b DOUBLE PRECISION NOT NULL DEFAULT 0,
    results JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    last_error TEXT NOT NULL DEFAULT '',
    run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    locked_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jobs_poll ON jobs(status, run_at) WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS system_settings (
    id INT PRIMARY KEY CHECK (id = 1),
    crawler_mode TEXT NOT NULL DEFAULT 'native' CHECK (crawler_mode IN ('native', 'browser')),
    browser_sidecar_url TEXT NOT NULL DEFAULT '',
    rate_limit_per_min INT NOT NULL DEFAULT 20,
    turnstile_enabled BOOLEAN NOT NULL DEFAULT false,
    turnstile_site_key TEXT NOT NULL DEFAULT '',
    pii_redaction_enabled BOOLEAN NOT NULL DEFAULT true,
    retention_days INT NOT NULL DEFAULT 180,
    daily_backup_enabled BOOLEAN NOT NULL DEFAULT true,
    last_backup_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
