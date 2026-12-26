package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/config"
	"github.com/sitelm/sitelm/internal/inbox"
	"github.com/sitelm/sitelm/pkg/ext"
	"github.com/sitelm/sitelm/pkg/providers"
)

type Server struct {
	pool    *pgxpool.Pool
	cfg     *config.Config
	hub     *inbox.Hub
	hooks   ext.Hooks
	startAt time.Time
	rlMu    sync.Mutex
	rlHits  map[string][]time.Time
}

type AuthUser = ext.AuthUser

func NewServer(pool *pgxpool.Pool, cfg *config.Config, hub *inbox.Hub, hooks ...ext.Hooks) *Server {
	var h ext.Hooks
	if len(hooks) > 0 {
		h = hooks[0]
	}
	return &Server{
		pool:    pool,
		cfg:     cfg,
		hub:     hub,
		hooks:   h.WithDefaults(),
		startAt: time.Now(),
		rlHits:  make(map[string][]time.Time),
	}
}

func (s *Server) Router(staticHandler http.Handler) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(middleware.RealIP)

	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := s.pool.Ping(ctx); err != nil {
			writeJSON(w, 503, map[string]any{"status": "unhealthy", "error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"status": "ok", "version": "1.0.0"})
	})

	// Public capability discovery (OSS vs Cloud)
	r.With(authCORS).Get("/api/capabilities", s.handleCapabilities)

	// OpenAI-compatible API
	r.Post("/v1/chat/completions", s.handleOpenAICompat)

	// Public widget & hosted chat API (permissive CORS for customer embeds)
	r.Route("/api/public", func(pr chi.Router) {
		pr.Use(publicCORS)
		pr.Get("/bots/{slug}/config", s.handlePublicBotConfig)
		pr.Post("/bots/{slug}/chat/stream", s.handlePublicChatStream)
		pr.Post("/bots/{slug}/leads", s.handlePublicLead)
		pr.Post("/bots/{slug}/escalate", s.handlePublicEscalate)
		pr.Post("/bots/{slug}/messages/{msgId}/feedback", s.handlePublicFeedback)
		pr.Get("/bots/{slug}/conversations/{convId}/stream", s.handlePublicConvStream)
	})

	// Public auth endpoints
	r.Route("/api/auth", func(ar chi.Router) {
		ar.Use(authCORS)
		ar.Options("/*", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		})
		ar.Get("/status", s.handleAuthStatus)
		ar.Post("/setup", s.handleAuthSetup)
		ar.Post("/signup", s.handleAuthSignup)
		ar.Post("/login", s.handleAuthLogin)
		ar.Get("/handoff", s.handleAuthHandoff)
		ar.Post("/logout", s.handleAuthLogout)
		ar.Post("/forgot-password", s.handleForgotPassword)
		ar.Post("/reset-password", s.handleResetPassword)
		ar.Post("/accept-invite", s.handleAcceptInvite)
		ar.With(s.requireAuth).Get("/me", s.handleAuthMe)
		ar.With(s.requireAuth).Patch("/account", s.handleUpdateAccount)
		ar.With(s.requireAuth).Post("/password", s.handleChangePassword)
		ar.With(s.requireAuth).Get("/sessions", s.handleListSessions)
		ar.With(s.requireAuth).Delete("/sessions/{id}", s.handleRevokeSession)
		ar.With(s.requireAuth).Post("/sessions/revoke-all", s.handleRevokeAllSessions)
	})

	// Authenticated workspace & bot API
	r.Group(func(ar chi.Router) {
		ar.Use(s.requireAuth)

		// Bots
		ar.Get("/api/bots", s.handleListBots)
		ar.With(s.requireRole("owner", "admin")).Post("/api/bots", s.handleCreateBot)
		ar.Get("/api/bots/{id}", s.handleGetBot)
		ar.Get("/api/bots/{id}/overview", s.handleGetBotOverview)
		ar.With(s.requireRole("owner", "admin")).Patch("/api/bots/{id}", s.handleUpdateBot)
		ar.With(s.requireRole("owner", "admin")).Patch("/api/bots/{id}/appearance", s.handleUpdateBotAppearance)
		ar.With(s.requireRole("owner", "admin")).Post("/api/bots/{id}/reindex", s.handleReindexBot)
		ar.With(s.requireRole("owner")).Delete("/api/bots/{id}", s.handleDeleteBot)

		// Knowledge base, sources, crawled pages, chunks, Q&A & feedback
		ar.Get("/api/bots/{id}/sources", s.handleListSources)
		ar.With(s.requireRole("owner", "admin")).Post("/api/bots/{id}/sources", s.handleCreateSource)
		ar.With(s.requireRole("owner", "admin")).Post("/api/bots/{id}/sources/upload", s.handleUploadSource)
		ar.With(s.requireRole("owner", "admin")).Post("/api/bots/{id}/sources/{sourceId}/sync", s.handleSyncSource)
		ar.With(s.requireRole("owner", "admin")).Patch("/api/bots/{id}/sources/{sourceId}/rules", s.handleUpdateSourceRules)
		ar.With(s.requireRole("owner", "admin")).Delete("/api/bots/{id}/sources/{sourceId}", s.handleDeleteSource)
		ar.Get("/api/bots/{id}/sources/{sourceId}/pages", s.handleListSourcePages)
		ar.Patch("/api/bots/{id}/pages/{pageId}", s.handleTogglePage)
		ar.Get("/api/bots/{id}/pages/{pageId}/chunks", s.handleListPageChunks)
		ar.Post("/api/bots/{id}/pages/{pageId}/recrawl", s.handleRecrawlPage)

		ar.Get("/api/bots/{id}/qa", s.handleListQA)
		ar.Post("/api/bots/{id}/qa", s.handleCreateQA)
		ar.Patch("/api/bots/{id}/qa/{qaId}", s.handleUpdateQA)
		ar.Delete("/api/bots/{id}/qa/{qaId}", s.handleDeleteQA)
		ar.Get("/api/bots/{id}/qa.csv", s.handleExportQACSV)
		ar.Get("/api/bots/{id}/feedback", s.handleListFeedback)
		ar.Post("/api/bots/{id}/feedback/{msgId}/dismiss", s.handleDismissFeedback)

		// Live Inbox
		ar.Get("/api/bots/{id}/conversations", s.handleListConversations)
		ar.Get("/api/bots/{id}/conversations/{convId}", s.handleGetConversation)
		ar.Post("/api/bots/{id}/conversations/{convId}/takeover", s.handleTakeover)
		ar.Post("/api/bots/{id}/conversations/{convId}/reply", s.handleAgentReply)
		ar.Post("/api/bots/{id}/conversations/{convId}/resolve", s.handleResolveConversation)
		ar.Get("/api/bots/{id}/inbox/stream", s.handleInboxStream)

		// Playground RAG Debugger & Evals
		ar.Post("/api/bots/{id}/playground", s.handlePlayground)
		ar.Get("/api/bots/{id}/evals", s.handleListEvals)
		ar.Post("/api/bots/{id}/evals/cases", s.handleCreateEvalCase)
		ar.Post("/api/bots/{id}/evals/run", s.handleRunEvals)

		// Analytics & Leads
		ar.Get("/api/bots/{id}/analytics", s.handleAnalytics)
		ar.Get("/api/bots/{id}/leads", s.handleListLeads)
		ar.Get("/api/bots/{id}/leads.csv", s.handleExportLeadsCSV)
		ar.Patch("/api/bots/{id}/lead-config", s.handleUpdateLeadConfig)

		// Install check, Actions, Tools, MCP, API Keys, Webhooks
		ar.Post("/api/bots/{id}/verify-domains", s.handleVerifyDomains)
		ar.Get("/api/bots/{id}/actions", s.handleListActions)
		ar.Post("/api/bots/{id}/tools", s.handleSaveTool)
		ar.Post("/api/bots/{id}/tools/{toolId}/test", s.handleTestTool)
		ar.Delete("/api/bots/{id}/tools/{toolId}", s.handleDeleteTool)
		ar.Post("/api/bots/{id}/api-keys", s.handleCreateAPIKey)
		ar.Delete("/api/bots/{id}/api-keys/{keyId}", s.handleRevokeAPIKey)
		ar.Post("/api/bots/{id}/webhooks", s.handleCreateWebhook)
		ar.Post("/api/bots/{id}/webhooks/deliveries/{delivId}/replay", s.handleReplayWebhook)

		// Workspace Providers, Team & System
		ar.Get("/api/providers", s.handleListProviders)
		ar.With(s.requireRole("owner")).Post("/api/providers", s.handleCreateProvider)
		ar.With(s.requireRole("owner")).Patch("/api/providers/{id}", s.handleUpdateProvider)
		ar.With(s.requireRole("owner")).Post("/api/providers/{id}/test", s.handleTestProvider)
		ar.With(s.requireRole("owner")).Delete("/api/providers/{id}", s.handleDeleteProvider)

		ar.Get("/api/team", s.handleListTeam)
		ar.With(s.requireRole("owner", "admin")).Post("/api/team/invite", s.handleCreateInvite)
		ar.With(s.requireRole("owner")).Patch("/api/team/{userId}/role", s.handleUpdateMemberRole)
		ar.With(s.requireRole("owner")).Delete("/api/team/{userId}", s.handleRemoveMember)

		ar.Get("/api/system", s.handleGetSystem)
		ar.With(s.requireRole("owner")).Patch("/api/system/settings", s.handleUpdateSystemSettings)
		ar.With(s.requireRole("owner")).Post("/api/system/jobs/{jobId}/retry", s.handleRetryJob)
		ar.With(s.requireRole("owner")).Post("/api/system/jobs/retry-failed", s.handleRetryFailedJobs)
		ar.With(s.requireRole("owner")).Get("/api/system/backup", s.handleDownloadBackup)

		if s.hooks.MountAuth != nil {
			s.hooks.MountAuth(ar)
		}
	})

	if s.hooks.MountPublic != nil {
		s.hooks.MountPublic(r)
	}

	if staticHandler != nil {
		r.NotFound(staticHandler.ServeHTTP)
	}
	return r
}

func (s *Server) handleCapabilities(w http.ResponseWriter, r *http.Request) {
	var user *ext.AuthUser
	if s.pool != nil {
		if c, err := r.Cookie(auth.SessionCookieName); err == nil && c.Value != "" {
			var u ext.AuthUser
			if err := s.pool.QueryRow(r.Context(), `
				SELECT u.id::text, u.workspace_id::text, u.name, u.email, u.role, u.theme
				FROM sessions s
				JOIN users u ON u.id = s.user_id
				WHERE s.token_hash = $1 AND s.expires_at > now()
			`, auth.HashToken(c.Value)).Scan(&u.ID, &u.WorkspaceID, &u.Name, &u.Email, &u.Role, &u.Theme); err == nil {
				user = &u
			}
		}
	}
	writeJSON(w, 200, s.hooks.Capabilities(r.Context(), user))
}

func writeQuotaErr(w http.ResponseWriter, err error) {
	var qe *ext.QuotaError
	if errors.As(err, &qe) {
		writeJSON(w, 402, map[string]any{
			"error":       qe.Message,
			"code":        qe.Code,
			"upgrade_url": qe.UpgradeURL,
		})
		return
	}
	writeJSON(w, 403, map[string]any{"error": err.Error()})
}

func isAllowedAuthOrigin(origin string) bool {
	if origin == "" {
		return false
	}
	allowed := map[string]bool{
		"http://localhost:3100":  true,
		"http://127.0.0.1:3100":  true,
		"https://sitelm.com":     true,
		"https://www.sitelm.com": true,
	}
	for _, raw := range strings.Split(os.Getenv("SITE_ORIGIN"), ",") {
		if trimmed := strings.TrimRight(strings.TrimSpace(raw), "/"); trimmed != "" {
			allowed[trimmed] = true
		}
	}
	return allowed[strings.TrimRight(origin, "/")]
}

func authCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if isAllowedAuthOrigin(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Vary", "Origin")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func publicCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(auth.SessionCookieName)
		if err != nil || c.Value == "" {
			writeJSON(w, 401, map[string]any{"error": "authentication required"})
			return
		}
		tokenHash := auth.HashToken(c.Value)
		var u AuthUser
		var sessID string
		err = s.pool.QueryRow(r.Context(), `
			SELECT s.id::text, u.id::text, u.workspace_id::text, u.name, u.email, u.role, u.theme
			FROM sessions s
			JOIN users u ON u.id = s.user_id
			WHERE s.token_hash = $1 AND s.expires_at > now()
		`, tokenHash).Scan(&sessID, &u.ID, &u.WorkspaceID, &u.Name, &u.Email, &u.Role, &u.Theme)
		if err != nil {
			writeJSON(w, 401, map[string]any{"error": "session expired"})
			return
		}
		_, _ = s.pool.Exec(r.Context(), `UPDATE sessions SET last_seen_at = now() WHERE id = $1`, sessID)
		_, _ = s.pool.Exec(r.Context(), `UPDATE users SET last_active_at = now() WHERE id = $1`, u.ID)
		ctx := ext.WithUser(r.Context(), u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) requireRole(allowed ...string) func(http.Handler) http.Handler {
	set := map[string]bool{}
	for _, r := range allowed {
		set[r] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			if !set[u.Role] {
				writeJSON(w, 403, map[string]any{"error": "insufficient permissions for this action"})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func currentUser(r *http.Request) AuthUser {
	u, _ := ext.UserFromContext(r.Context())
	return u
}

func (s *Server) checkRateLimit(key string, limit int) bool {
	if limit <= 0 {
		limit = 20
	}
	s.rlMu.Lock()
	defer s.rlMu.Unlock()
	now := time.Now()
	cutoff := now.Add(-1 * time.Minute)
	var kept []time.Time
	for _, t := range s.rlHits[key] {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= limit {
		s.rlHits[key] = kept
		return false
	}
	s.rlHits[key] = append(kept, now)
	return true
}

func (s *Server) resolveProviderClient(ctx context.Context, providerID string) (providers.Client, string, string, error) {
	var kind, baseURL, keyEnc, name string
	err := s.pool.QueryRow(ctx, `
		SELECT name, kind, base_url, api_key_enc FROM ai_providers WHERE id = $1
	`, providerID).Scan(&name, &kind, &baseURL, &keyEnc)
	if err != nil {
		return nil, "", "", err
	}
	apiKey, err := auth.Decrypt(s.cfg.SecretKey, keyEnc)
	if err != nil {
		return nil, "", "", err
	}
	return providers.NewClient(providers.ProviderConfig{Kind: kind, BaseURL: baseURL, APIKey: apiKey}), kind, name, nil
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	return strings.Trim(b.String(), "-")
}
