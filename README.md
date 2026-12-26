# <img src="web/public/logo.svg" width="32" height="32" align="top" alt="SiteLM logo" /> SiteLM

**Open-source, self-hosted alternative to SiteGPT and CustomGPT.ai.**

Deploy a grounded AI support chatbot over your docs, sitemaps, `llms.txt`, PDFs, and Markdown files in under 3 minutes — inside a single Go binary backed by PostgreSQL + `pgvector`. Zero mandatory Redis, Qdrant, or MinIO sidecars.

> **Want zero-maintenance hosting, dynamic React/Next.js crawling, or a 25-client white-label Agency portal?** Start a 14-day free trial on **[SiteLM Cloud (sitelm.com)](https://sitelm.com)** — no credit card required.

## Why SiteLM?

| Capability | SiteLM (OSS) | Hosted SaaS (SiteGPT / CustomGPT) |
| --- | --- | --- |
| License & ownership | MIT self-hosted | Proprietary SaaS |
| Default stack | **2 containers** (`sitelm` + `postgres/pgvector`) | Black-box cloud |
| Bring your own LLM | OpenAI, Anthropic, Gemini, Ollama, OpenAI-compat | Marked-up credits or add-on |
| Per-message markup | **$0** | Tiered quotas & overages |
| Embed widget | `< 11 KB` gzipped Preact Shadow-DOM | Heavy third-party iframe/JS |
| White-label footer | Free | Paid tier add-on |
| Live human handoff | Built-in SSE inbox | Higher plan |
| Hybrid retrieval | `pgvector` HNSW + Postgres FTS + RRF + 2× Q&A boost | Opaque |
| RAG debugger & evals | Side-by-side trace + model evals | Limited |
| OpenAI-compatible API | `POST /v1/chat/completions` (`slm_live_*`) | Custom REST |

## 3-Minute Quick Start (Docker Compose)

```bash
git clone https://github.com/sitelm/sitelm.git
cd sitelm
cp .env.example .env
# Generate a strong secret key
sed -i.bak "s/change-me-to-a-64-char-hex-string/$(openssl rand -hex 32)/" .env && rm -f .env.bak

docker compose up -d
```

Open **http://localhost:8080** and finish the 1-minute setup wizard:
1. Create your owner account.
2. Add an AI provider (OpenAI, Anthropic, Gemini, local Ollama, or any OpenAI-compatible URL).
3. Crawl your website/sitemap or upload docs.
4. Paste the one-line embed tag onto your site.

### Optional Profiles

```bash
# Run with local Ollama (zero API cost)
docker compose --profile ollama up -d

# Run with optional headless browser crawler sidecar for JS SPAs
docker compose --profile browser up -d
```

## Embed on Any Site

Floating launcher + responsive drawer (Shadow-DOM isolated, inherits zero host CSS):

```html
<script defer src="https://chat.yourdomain.com/widget.js" data-bot="your-bot-slug"></script>
```

Inline docs assistant:

```html
<div style="height: 520px" data-sitelm-inline="your-bot-slug"></div>
<script defer src="https://chat.yourdomain.com/widget.js" data-bot="your-bot-slug"></script>
```

Every setting in **Appearance** (`/bots/:id/appearance`) stays in 1:1 sync across the hosted chat (`/chat/:slug`), inline embed, and floating widget.

## Architecture

```
┌───────────────────────────────────────────────────────────┐
│  sitelm (low-footprint single static binary)              │
│  • Chi REST + SSE streaming + OpenAI /v1/chat/completions │
│  • Embedded React 19 + Tailwind v4 dashboard (go:embed)   │
│  • Embedded Preact Shadow-DOM widget (<11 KB gzipped)     │
│  • Native concurrent HTML/sitemap/llms.txt crawler        │
│  • Hybrid RAG (pgvector + Postgres FTS + RRF)             │
│  • Postgres FOR UPDATE SKIP LOCKED worker + HMAC webhooks │
└──────────────────────────┬────────────────────────────────┘
                           │
              ┌────────────▼────────────┐
              │ PostgreSQL 16+ pgvector │
              │ (data, vectors, queue)  │
              └─────────────────────────┘
```

## Local Development

Requirements: Go 1.27+, Node 22+, PostgreSQL 16+ with `pgvector`.

```bash
createdb sitelm_dev
psql sitelm_dev -c "CREATE EXTENSION IF NOT EXISTS vector;"

export DATABASE_URL="postgres://$(whoami)@localhost:5432/sitelm_dev?sslmode=disable"
export SITELM_SECRET_KEY="$(openssl rand -hex 32)"

make build
./sitelm migrate
./sitelm seed-demo   # Optional: creates demo workspace (admin@sitelm.com / sitelm1234)
./sitelm serve
```

## CLI Commands

- `sitelm serve` — Run migrations check, background worker, and HTTP server.
- `sitelm migrate` — Apply SQL migrations.
- `sitelm seed-demo` — Seed realistic demo workspace, docs, inbox threads, leads, and evals.
- `sitelm reset-password <email>` — Reset a local user password without SMTP.

## License

MIT — see [LICENSE](LICENSE).
