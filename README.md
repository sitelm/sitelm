# <img src="web/public/logo.svg" width="32" height="32" align="top" alt="SiteLM logo" /> SiteLM

[![CI](https://github.com/sitelm/sitelm/actions/workflows/ci.yml/badge.svg)](https://github.com/sitelm/sitelm/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/sitelm/sitelm)](https://github.com/sitelm/sitelm/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Widget](https://img.shields.io/badge/widget-10.5%20KB%20gzipped-0F766E)
[![SiteLM Cloud](https://img.shields.io/badge/Managed%20Cloud-14--day%20free%20trial-1D4ED8)](https://sitelm.com)

**Open-source, self-hosted alternative to SiteGPT and CustomGPT.ai.**

Deploy a grounded AI support chatbot over your docs, sitemaps, `llms.txt`, PDFs, and Markdown files in under 3 minutes — inside a single Go binary backed by PostgreSQL + `pgvector`. Zero mandatory Redis, Qdrant, or MinIO sidecars.

> **Want zero-maintenance hosting, dynamic React/Next.js crawling, or a 25-client white-label Agency portal?** Start a 14-day free trial on **[SiteLM Cloud (sitelm.com)](https://sitelm.com)** — no credit card required.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/overview-light.png" />
    <img alt="SiteLM Dashboard Overview" src="docs/screenshots/overview-light.png" width="100%" />
  </picture>
</p>

## Product Tour

| Answer Tester & Source Match % | Live Human Takeover Inbox |
| :---: | :---: |
| <img src="docs/screenshots/answer-tester.png" alt="SiteLM Answer Tester with matched source citations" width="100%" /> | <img src="docs/screenshots/live-inbox.png" alt="SiteLM Live Inbox with escalated thread and human handoff" width="100%" /> |
| Test prompts against indexed docs and inspect exact section citations, latency, and meaning/keyword match scores. | Watch conversations stream live, review AI context and confidence, and step in seamlessly with one click. |

| 1:1 Appearance & 10 KB Isolated Widget | Accuracy Evals: Cloud LLMs vs Local Ollama (`$0`) |
| :---: | :---: |
| <img src="docs/screenshots/appearance-widget.png" alt="SiteLM Appearance editor synced 1:1 with live floating chat widget" width="100%" /> | <img src="docs/screenshots/model-evals.png" alt="SiteLM Accuracy Evals comparing GPT-4.1-mini against local Ollama" width="100%" /> |
| Customize brand color, starter prompts, handoff, and free white-labeling — synced 1:1 across hosted chat, inline embeds, and `/widget.js`. | Benchmark pass rate, citation accuracy, latency, and cost before switching models or prompts. |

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

## Managed SiteLM Cloud & White-Label Agency Portals

Prefer not to manage Docker servers, PostgreSQL upgrades, dynamic React/Next.js crawlers, or multi-client SSL domains?

<p align="center">
  <a href="https://sitelm.com">
    <img alt="SiteLM Cloud — Turn your docs into a cited AI support agent" src="docs/screenshots/sitelm-cloud.png" width="100%" />
  </a>
</p>

- **[SiteLM Cloud (sitelm.com)](https://sitelm.com)** — 14-day free trial (no credit card), flat pricing from `$29/mo`, free white-labeling, and `$0` markup with your own OpenAI, Anthropic, or Gemini key.
- **[Agency Client Portals (sitelm.com/agencies)](https://sitelm.com/agencies)** — Host up to 25 isolated client chatbots with your own branded client login portal at `chat.youragency.com` for `$99/mo`.
- **[15-Second Live URL Preview (sitelm.com/try)](https://sitelm.com/try)** — Paste any docs URL to preview a cited SiteLM agent immediately with no signup.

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
