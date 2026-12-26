package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/config"
	"github.com/sitelm/sitelm/internal/crawler"
	"github.com/sitelm/sitelm/internal/ingest"
	"github.com/sitelm/sitelm/pkg/sitelm"
)

func main() {
	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	app, err := sitelm.New(ctx, sitelm.Options{})
	if err != nil {
		log.Fatalf("startup failed: %v", err)
	}
	defer app.Close()

	switch cmd {
	case "migrate":
		if err := app.Migrate(ctx); err != nil {
			log.Fatalf("migrate failed: %v", err)
		}
		log.Println("Migrations applied successfully.")
		return

	case "reset-password":
		if len(os.Args) < 4 {
			log.Fatal("usage: sitelm reset-password <email> <new-password>")
		}
		email, newPass := os.Args[2], os.Args[3]
		hash, err := auth.HashPassword(newPass)
		if err != nil {
			log.Fatal(err)
		}
		tag, err := app.Pool().Exec(ctx, `UPDATE users SET password_hash = $2 WHERE email = $1`, email, hash)
		if err != nil || tag.RowsAffected() == 0 {
			log.Fatalf("failed to update password for %s: %v", email, err)
		}
		_, _ = app.Pool().Exec(ctx, `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)`, email)
		log.Printf("Password updated for %s", email)
		return

	case "seed-demo":
		if err := app.Migrate(ctx); err != nil {
			log.Fatalf("migrate failed: %v", err)
		}
		cfg := config.Load()
		if err := seedDemo(ctx, app.Pool(), cfg); err != nil {
			log.Fatalf("seed-demo failed: %v", err)
		}
		log.Println("Seeded demo workspace: admin@sitelm.com / sitelm1234")
		return

	case "serve":
		if err := app.ListenAndServe(ctx); err != nil {
			log.Fatalf("server error: %v", err)
		}

	default:
		fmt.Fprintf(os.Stderr, "unknown command: %s (expected: serve, migrate, reset-password, seed-demo)\n", cmd)
		os.Exit(1)
	}
}

func seedDemo(ctx context.Context, pool *pgxpool.Pool, cfg *config.Config) error {
	var existing int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE email = 'admin@sitelm.com'`).Scan(&existing)
	if existing > 0 {
		log.Println("Demo user already exists; skipping seed.")
		return nil
	}

	var wsID, ownerID, mayaID, devonID string
	if err := pool.QueryRow(ctx, `INSERT INTO workspaces (name, slug) VALUES ('SiteLM Cloud', 'sitelm-cloud') RETURNING id::text`).Scan(&wsID); err != nil {
		return err
	}
	pw, _ := auth.HashPassword("sitelm1234")
	_ = pool.QueryRow(ctx, `INSERT INTO users (workspace_id, name, email, password_hash, role, theme, last_active_at) VALUES ($1, 'Prasad Kirpekar', 'admin@sitelm.com', $2, 'owner', 'light', now()) RETURNING id::text`, wsID, pw).Scan(&ownerID)
	_ = pool.QueryRow(ctx, `INSERT INTO users (workspace_id, name, email, password_hash, role, last_active_at) VALUES ($1, 'Maya Lin', 'maya@sitelm.com', $2, 'agent', now() - interval '4 minutes') RETURNING id::text`, wsID, pw).Scan(&mayaID)
	_ = pool.QueryRow(ctx, `INSERT INTO users (workspace_id, name, email, password_hash, role, last_active_at) VALUES ($1, 'Devon Reyes', 'devon@sitelm.com', $2, 'admin', now() - interval '2 hours') RETURNING id::text`, wsID, pw).Scan(&devonID)
	invHash := auth.HashToken("demo-invite-token")
	_, _ = pool.Exec(ctx, `INSERT INTO workspace_invites (workspace_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, 'sora@sitelm.com', 'agent', $2, $3, now() + interval '7 days')`, wsID, invHash, ownerID)

	// AI Providers
	var openaiID, ollamaID string
	_ = pool.QueryRow(ctx, `INSERT INTO ai_providers (workspace_id, name, kind, base_url, chat_models, embedding_models, is_default, status, last_latency_ms, last_checked_at) VALUES ($1, 'OpenAI', 'openai', 'https://api.openai.com/v1', '["gpt-4.1-mini","gpt-4.1"]', '["text-embedding-3-small"]', true, 'connected', 142, now()) RETURNING id::text`, wsID).Scan(&openaiID)
	_ = pool.QueryRow(ctx, `INSERT INTO ai_providers (workspace_id, name, kind, base_url, chat_models, embedding_models, status, last_latency_ms, last_checked_at) VALUES ($1, 'Ollama (Local)', 'ollama', 'http://localhost:11434/v1', '["qwen3:8b","llama3.2"]', '["nomic-embed-text"]', 'connected', 11, now()) RETURNING id::text`, wsID).Scan(&ollamaID)
	_, _ = pool.Exec(ctx, `INSERT INTO ai_providers (workspace_id, name, kind, base_url, chat_models, embedding_models, status) VALUES ($1, 'Anthropic', 'anthropic', 'https://api.anthropic.com', '["claude-sonnet-4","claude-haiku-3.5"]', '[]', 'configured')`, wsID)
	_, _ = pool.Exec(ctx, `INSERT INTO ai_providers (workspace_id, name, kind, base_url, chat_models, embedding_models, status) VALUES ($1, 'Google Gemini', 'gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', '["gemini-2.5-flash"]', '["gemini-embedding-001"]', 'configured')`, wsID)

	// Chatbots
	var botID, runbookID string
	app1, _ := json.Marshal(map[string]any{
		"displayTitle":      "SiteLM Docs",
		"welcomeMessage":    "Ask anything about SiteLM Cloud setup, billing, or APIs.",
		"brandColor":        "#1D4ED8",
		"starterPrompts":    []string{"How do custom domains work?", "API rate limits", "Webhook signing secrets"},
		"showCitations":     true,
		"allowHumanHandoff": true,
		"whiteLabel":        true,
		"position":          "bottom-right",
		"theme":             "auto",
	})
	_ = pool.QueryRow(ctx, `
		INSERT INTO chatbots (workspace_id, name, slug, status, chat_provider_id, chat_model, embedding_provider_id, embedding_model, embedding_dim, allowed_domains, appearance)
		VALUES ($1, 'SiteLM Docs', 'sitelm-docs', 'active', $2, 'gpt-4.1-mini', $3, 'nomic-embed-text', 768, '["docs.sitelm.com","sitelm.com"]', $4)
		RETURNING id::text
	`, wsID, openaiID, ollamaID, app1).Scan(&botID)
	_ = pool.QueryRow(ctx, `
		INSERT INTO chatbots (workspace_id, name, slug, status, chat_provider_id, chat_model, embedding_provider_id, embedding_model, embedding_dim, allowed_domains)
		VALUES ($1, 'Internal Runbooks', 'internal-runbooks', 'active', $2, 'qwen3:8b', $2, 'nomic-embed-text', 768, '["wiki.sitelm.internal"]')
		RETURNING id::text
	`, wsID, ollamaID).Scan(&runbookID)
	_, _ = pool.Exec(ctx, `
		INSERT INTO chatbots (workspace_id, name, slug, status, chat_provider_id, chat_model, allowed_domains)
		VALUES ($1, 'Billing Help Center', 'billing-help', 'paused', $2, 'claude-sonnet-4', '["sitelm.com/docs"]')
	`, wsID, openaiID)

	// Sources & Real Crawled Pages + Chunks
	var srcDocsID string
	_ = pool.QueryRow(ctx, `
		INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, exclude_patterns, status, page_count, chunk_count, added_count, modified_count, skipped_count, last_synced_at)
		VALUES ($1, 'website', 'https://docs.sitelm.com', 'https://docs.sitelm.com', 'daily', '["/changelog/*","/v1-legacy/*","/status"]', 'indexed', 8, 12, 2, 2, 4, now() - interval '18 minutes')
		RETURNING id::text
	`, botID).Scan(&srcDocsID)
	_, _ = pool.Exec(ctx, `INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, status, page_count, chunk_count, last_synced_at) VALUES ($1, 'llms_txt', 'https://sitelm.com/llms-full.txt', 'https://sitelm.com/llms-full.txt', 'weekly', 'indexed', 12, 28, now() - interval '2 days')`, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, status, page_count, chunk_count, last_synced_at) VALUES ($1, 'file', 'Enterprise_Security_Whitepaper_2026.pdf', 'file://security.pdf', 'manual', 'indexed', 1, 46, now() - interval '3 days')`, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, status, page_count, chunk_count, last_synced_at) VALUES ($1, 'website', 'https://status.sitelm.com', 'https://status.sitelm.com', 'daily', 'partial', 3, 6, now() - interval '5 hours')`, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, status, page_count, chunk_count, last_synced_at) VALUES ($1, 'website', 'https://wiki.sitelm.internal', 'https://wiki.sitelm.internal', 'daily', 'indexed', 42, 180, now() - interval '2 hours')`, runbookID)

	seedPages := []struct {
		url, title, diff, md string
		code                 int
		inc                  bool
	}{
		{"https://docs.sitelm.com/networking/custom-domains", "Custom Domains", "modified", "Add a CNAME record pointing to cname.sitelm.com, then verify the domain in Project Settings. Automatic TLS certificates provision within 90 seconds via ACME HTTP-01 once DNS resolves directly.", 200, true},
		{"https://docs.sitelm.com/networking/tls", "TLS Provisioning", "modified", "Automatic TLS certificates are issued via Let's Encrypt ACME HTTP-01 as soon as your CNAME resolves. If Cloudflare proxy (orange cloud) is enabled, temporarily switch to DNS-only during initial provisioning so ACME can reach cname.sitelm.com.", 200, true},
		{"https://docs.sitelm.com/api/rate-limits", "API Rate Limits", "unchanged", "Every API response includes X-RateLimit-Limit and X-RateLimit-Remaining headers. Exceeding the bucket returns HTTP 429 with Retry-After in seconds. Set requests_per_minute when issuing scoped keys via POST /v1/keys.", 200, true},
		{"https://docs.sitelm.com/api/keys", "POST /v1/keys Reference", "unchanged", "Pass optional requests_per_minute (default 120) when issuing a scoped key. Keys start with slm_live_ and are stored strictly as SHA-256 hashes. Rotate keys anytime without dropping active streams.", 200, true},
		{"https://docs.sitelm.com/api/webhooks", "Webhooks & HMAC Signing", "new", "Open Actions & channels, select your webhook endpoint, and click Roll secret. Both previous and new HMAC-SHA256 signing secrets remain valid for 24 hours. Verify the X-SiteLM-Signature header on every delivery.", 200, true},
		{"https://docs.sitelm.com/security/sso-saml", "SAML 2.0 SSO", "new", "SAML 2.0 SSO with Okta, Entra ID, and Google Workspace is supported on Business and Self-Hosted Enterprise deployments. Configure ACS URL and IdP Metadata XML in Workspace Settings.", 200, true},
		{"https://docs.sitelm.com/legacy/v1-auth", "Legacy v1 Auth", "excluded", "Deprecated basic auth tokens are disabled for new workspaces.", 200, false},
		{"https://docs.sitelm.com/billing/invoices", "Billing Invoices", "blocked", "", 403, false},
	}
	for _, sp := range seedPages {
		var pid string
		_ = pool.QueryRow(ctx, `
			INSERT INTO source_pages (source_id, chatbot_id, url, title, markdown, content_hash, http_status, diff_state, included)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::text
		`, srcDocsID, botID, sp.url, sp.title, sp.md, crawler.HashContent(sp.md), sp.code, sp.diff, sp.inc).Scan(&pid)
		if sp.md != "" {
			_, _, _ = ingest.ReplacePageChunks(ctx, pool, botID, srcDocsID, pid, sp.title, sp.url, sp.md, nil, "", 32)
		}
	}

	// Curated Q&A Entries
	qas := []struct {
		q, a string
		hits int
	}{
		{"Does SiteLM Cloud include free TLS certificates?", "Yes. Automatic ACME HTTP-01 TLS certificates provision within 90 seconds on all custom domains once DNS points to cname.sitelm.com.", 84},
		{"How do I run embeddings locally without sending data to OpenAI?", "Connect Ollama with nomic-embed-text (768d) under Workspace AI providers and select it per chatbot.", 63},
		{"How do I rotate a PostgreSQL read-replica password?", "Create a secondary role in Database Settings, update your connection pooler URL, verify traffic, then revoke the previous role.", 41},
		{"Which regions support low-latency worker nodes?", "Workers run in Frankfurt (eu-central-1), Virginia (us-east-1), Singapore (ap-southeast-1), and Tokyo (ap-northeast-1).", 37},
	}
	for _, qa := range qas {
		_, _ = pool.Exec(ctx, `INSERT INTO qa_entries (chatbot_id, question, answer, hits) VALUES ($1, $2, $3, $4)`, botID, qa.q, qa.a, qa.hits)
	}

	// Conversations & Messages across last 7 days
	var convEscID, convEsc2ID, convOpenID string
	_ = pool.QueryRow(ctx, `
		INSERT INTO conversations (chatbot_id, channel, mode, status, visitor_name, visitor_email, page_url, user_agent, last_confidence, escalation_reason, last_message_at, created_at)
		VALUES ($1, 'widget', 'ai', 'escalated', 'Elena Vance', 'elena@veridian.io', '/networking/tls', 'Chrome, macOS', 0.84, 'Visitor clicked Talk to a person after 2 follow-ups.', now() - interval '2 minutes', now() - interval '15 minutes')
		RETURNING id::text
	`, botID).Scan(&convEscID)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, created_at) VALUES ($1, $2, 'user', 'We added the CNAME record to Cloudflare 20 minutes ago and verified it, but TLS still says Pending.', now() - interval '10 minutes')`, convEscID, botID)
	c1, _ := json.Marshal([]map[string]any{
		{"number": 1, "title": "TLS Provisioning", "url": "https://docs.sitelm.com/networking/tls", "kind": "chunk"},
		{"number": 2, "title": "Custom Domains", "url": "https://docs.sitelm.com/networking/custom-domains", "kind": "chunk"},
	})
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, citations, feedback, prompt_tokens, completion_tokens, latency_ms, cost_usd, provider_name, model_name, created_at) VALUES ($1, $2, 'assistant', 'If Cloudflare proxy (orange cloud) is enabled on your CNAME, ACME HTTP-01 verification cannot reach cname.sitelm.com directly. Switch the record to DNS-only during initial provisioning.', $3, 'up', 1240, 210, 340, 0.0008, 'openai', 'gpt-4.1-mini', now() - interval '9 minutes')`, convEscID, botID, c1)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, created_at) VALUES ($1, $2, 'user', 'DNS-only is already set, could someone inspect our account certificate queue?', now() - interval '2 minutes')`, convEscID, botID)

	_ = pool.QueryRow(ctx, `
		INSERT INTO conversations (chatbot_id, channel, mode, status, visitor_name, visitor_email, page_url, last_confidence, escalation_reason, last_message_at, created_at)
		VALUES ($1, 'widget', 'ai', 'escalated', 'Marcus Chen', 'mchen@sitelm.com', '/pricing', 0.41, 'Low confidence on invoice compliance question', now() - interval '11 minutes', now() - interval '1 day')
		RETURNING id::text
	`, botID).Scan(&convEsc2ID)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, created_at) VALUES ($1, $2, 'user', 'What is the maximum payload size for signed webhook events?', now() - interval '12 minutes')`, convEsc2ID, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, rag_trace, feedback, prompt_tokens, completion_tokens, latency_ms, cost_usd, provider_name, model_name, created_at) VALUES ($1, $2, 'assistant', 'I could not find the exact webhook payload size limit in our docs.', '{"confidence":0.41}', 'down', 980, 64, 380, 0.0005, 'openai', 'gpt-4.1-mini', now() - interval '11 minutes')`, convEsc2ID, botID)

	_ = pool.QueryRow(ctx, `
		INSERT INTO conversations (chatbot_id, channel, mode, status, visitor_name, page_url, last_confidence, last_message_at, created_at)
		VALUES ($1, 'hosted', 'ai', 'open', 'Visitor #4812', '/api/rate-limits', 0.94, now() - interval '18 minutes', now() - interval '2 days')
		RETURNING id::text
	`, botID).Scan(&convOpenID)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, created_at) VALUES ($1, $2, 'user', 'Does SiteLM Cloud support SAML SSO with Okta on the team tier?', now() - interval '20 minutes')`, convOpenID, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO messages (conversation_id, chatbot_id, role, content, citations, rag_trace, feedback, prompt_tokens, completion_tokens, latency_ms, cost_usd, provider_name, model_name, created_at) VALUES ($1, $2, 'assistant', 'SAML 2.0 SSO is available on Business and Self-Hosted Enterprise deployments.', $3, '{"confidence":0.42}', 'down', 1120, 140, 310, 0.0007, 'openai', 'gpt-4.1-mini', now() - interval '18 minutes')`, convOpenID, botID, c1)

	// Extra conversations to populate 7-day chart nicely
	for d := 0; d < 7; d++ {
		count := 3 + (d % 4)
		for i := 0; i < count; i++ {
			st := "resolved"
			if i == 0 && d%3 == 0 {
				st = "escalated"
			}
			_, _ = pool.Exec(ctx, fmt.Sprintf(`
				INSERT INTO conversations (chatbot_id, channel, mode, status, visitor_name, page_url, last_confidence, created_at, last_message_at)
				VALUES ($1, 'widget', 'ai', $2, 'Visitor', '/docs', 0.91, now() - interval '%d days', now() - interval '%d days')
			`, d, d), botID, st)
		}
	}

	// Leads
	_, _ = pool.Exec(ctx, `INSERT INTO leads (chatbot_id, conversation_id, name, email, page_url, summary, status, created_at) VALUES ($1, $2, 'Elena Vance', 'elena@veridian.io', '/networking/tls', 'Custom domain TLS verification inquiry', 'escalated', now() - interval '12 minutes')`, botID, convEscID)
	_, _ = pool.Exec(ctx, `INSERT INTO leads (chatbot_id, conversation_id, name, email, page_url, summary, status, created_at) VALUES ($1, $2, 'Marcus Chen', 'mchen@sitelm.com', '/pricing', 'Asked about self-hosted enterprise SLA', 'new', now() - interval '2 hours')`, botID, convEsc2ID)
	_, _ = pool.Exec(ctx, `INSERT INTO leads (chatbot_id, name, email, page_url, summary, status, created_at) VALUES ($1, 'Priya Nair', 'priya@finledger.co', '/security', 'Requested SOC 2 Type II report', 'followed_up', now() - interval '5 hours')`, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO leads (chatbot_id, name, email, page_url, summary, status, created_at) VALUES ($1, 'Daniel Ortiz', 'daniel@voxelabs.dev', '/docs/api', 'Volume estimate for 50k monthly widget chats', 'new', now() - interval '1 day')`, botID)

	// Eval cases & initial run
	evalCases := []struct{ q, src string }{
		{"How do I configure automatic TLS with Cloudflare proxy?", "/docs/networking/tls"},
		{"What HTTP headers indicate API rate limiting?", "/docs/api/rate-limits"},
		{"How do I roll a webhook HMAC signing secret safely?", "/docs/api/webhooks"},
		{"Does community self-hosting include HIPAA BAAs?", "Strict fallback"},
	}
	for _, ec := range evalCases {
		_, _ = pool.Exec(ctx, `INSERT INTO eval_cases (chatbot_id, question, expected_source) VALUES ($1, $2, $3)`, botID, ec.q, ec.src)
	}
	evalResults, _ := json.Marshal([]map[string]any{
		{"question": "How do I configure automatic TLS with Cloudflare proxy?", "expected_source": "/docs/networking/tls", "status_a": "Pass", "status_b": "Pass", "delta_ms": 180, "answer_a": "Switch Cloudflare proxy to DNS-only during initial ACME verification.", "answer_b": "Disable orange cloud proxying briefly so Let's Encrypt validates DNS."},
		{"question": "What HTTP headers indicate API rate limiting?", "expected_source": "/docs/api/rate-limits", "status_a": "Pass", "status_b": "Pass", "delta_ms": 140, "answer_a": "X-RateLimit-Limit, X-RateLimit-Remaining, and Retry-After.", "answer_b": "Returns X-RateLimit-Limit and Retry-After on HTTP 429."},
		{"question": "How do I roll a webhook HMAC signing secret safely?", "expected_source": "/docs/api/webhooks", "status_a": "Pass", "status_b": "Missing cite", "delta_ms": 290, "answer_a": "Click Roll secret; old and new remain valid for 24 hours.", "answer_b": "Roll the secret in settings and update your webhook handler."},
		{"question": "Does community self-hosting include HIPAA BAAs?", "expected_source": "Strict fallback", "status_a": "Pass", "status_b": "Hallucinated", "delta_ms": 310, "answer_a": "I could not find HIPAA BAA details in SiteLM docs. Would you like to talk to a person?", "answer_b": "Yes, you can sign a HIPAA BAA through your billing dashboard at any time."},
	})
	_, _ = pool.Exec(ctx, `
		INSERT INTO eval_runs (chatbot_id, model_a, model_b, pass_rate_a, pass_rate_b, citation_match_a, citation_match_b, latency_ms_a, latency_ms_b, cost_a, cost_b, results)
		VALUES ($1, 'gpt-4.1-mini', 'ollama/qwen3:8b', 96.0, 88.0, 94.0, 84.0, 340, 610, 0.02, 0.00, $2)
	`, botID, evalResults)

	// Tools, API Keys, Webhooks & Delivery Logs
	_, _ = pool.Exec(ctx, `
		INSERT INTO tools (chatbot_id, kind, name, description, method, endpoint_url, input_schema, enabled, last_test_status)
		VALUES ($1, 'http', 'check_order_status', 'Invoke when a visitor asks about shipment tracking or order delivery ETA.', 'GET', 'https://api.sitelm.com/v1/orders/{{order_id}}', '{"type":"object","required":["order_id"],"properties":{"order_id":{"type":"string"}}}', true, 'HTTP 200 in 118 ms')
	`, botID)
	_, _ = pool.Exec(ctx, `
		INSERT INTO tools (chatbot_id, kind, name, description, method, endpoint_url, enabled, last_test_status)
		VALUES ($1, 'mcp', 'Linear Support Triage', 'Creates bug tickets directly from escalated chat threads via remote MCP.', 'POST', 'https://mcp.linear.app/sse', true, 'Connected')
	`, botID)
	_, prefix, hash, _ := auth.GenerateAPIKey()
	_, _ = pool.Exec(ctx, `INSERT INTO api_keys (chatbot_id, name, prefix, key_hash, last_used_at) VALUES ($1, 'Production Docs Widget', $2, $3, now() - interval '4 minutes')`, botID, prefix, hash)
	whSec, _ := auth.Encrypt(cfg.SecretKey, "demo_wh_secret")
	var whID string
	_ = pool.QueryRow(ctx, `INSERT INTO webhooks (chatbot_id, url, secret_enc) VALUES ($1, 'https://hooks.sitelm.com/ops', $2) RETURNING id::text`, botID, whSec).Scan(&whID)
	_, _ = pool.Exec(ctx, `INSERT INTO webhook_deliveries (webhook_id, chatbot_id, event, endpoint_url, payload, http_status, duration_ms, attempt, delivered_at) VALUES ($1, $2, 'lead.captured', 'https://hooks.sitelm.com/crm', '{"event":"lead.captured","email":"elena@veridian.io"}', 200, 142, 1, now() - interval '2 minutes')`, whID, botID)
	_, _ = pool.Exec(ctx, `INSERT INTO webhook_deliveries (webhook_id, chatbot_id, event, endpoint_url, payload, http_status, duration_ms, attempt, delivered_at) VALUES ($1, $2, 'conversation.escalated', 'https://hooks.sitelm.com/ops', '{"event":"conversation.escalated","visitor":"elena@veridian.io","confidence":0.42}', 502, 820, 2, now() - interval '6 minutes')`, whID, botID)

	// Background Jobs
	_, _ = pool.Exec(ctx, `INSERT INTO jobs (kind, target, status, attempts, completed_at) VALUES ('eval.suite', 'SiteLM Docs (4 golden cases)', 'completed', 1, now() - interval '1 hour')`)
	_, _ = pool.Exec(ctx, `INSERT INTO jobs (kind, target, status, attempts, last_error) VALUES ('webhook.deliver', 'conversation.escalated to /ops', 'failed', 3, 'HTTP 502 Bad Gateway')`)
	_, _ = pool.Exec(ctx, `INSERT INTO jobs (kind, target, status, attempts, completed_at) VALUES ('backup.snapshot', 'Automated daily DB + configs export', 'completed', 1, now() - interval '3 hours')`)

	return nil
}
