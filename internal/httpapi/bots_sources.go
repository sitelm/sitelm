package httpapi

import (
	"encoding/csv"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/internal/crawler"
	"github.com/sitelm/sitelm/internal/ingest"
	"github.com/sitelm/sitelm/internal/jobs"
)

func (s *Server) handleListBots(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	rows, err := s.pool.Query(r.Context(), `
		SELECT b.id::text, b.name, b.slug, b.status, b.chat_model, b.embedding_model, b.embedding_dim,
		       b.sync_schedule, b.allowed_domains, b.appearance, b.updated_at,
		       COALESCE((SELECT sum(page_count) FROM sources WHERE chatbot_id = b.id), 0) AS pages,
		       COALESCE((SELECT count(*) FROM conversations WHERE chatbot_id = b.id AND created_at > now() - interval '7 days'), 0) AS convs_7d,
		       COALESCE((SELECT count(*) FROM conversations WHERE chatbot_id = b.id AND status = 'escalated'), 0) AS escalated
		FROM chatbots b
		WHERE b.workspace_id = $1
		ORDER BY b.created_at ASC
	`, u.WorkspaceID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	defer rows.Close()
	bots := []map[string]any{}
	for rows.Next() {
		var id, name, slug, status, chatModel, embModel, syncSched string
		var embDim, pages, convs, escalated int
		var domainsRaw, appRaw []byte
		var updated time.Time
		if rows.Scan(&id, &name, &slug, &status, &chatModel, &embModel, &embDim, &syncSched, &domainsRaw, &appRaw, &updated, &pages, &convs, &escalated) == nil {
			var domains []string
			var appearance map[string]any
			_ = json.Unmarshal(domainsRaw, &domains)
			_ = json.Unmarshal(appRaw, &appearance)
			bots = append(bots, map[string]any{
				"id": id, "name": name, "slug": slug, "status": status,
				"chat_model": chatModel, "embedding_model": embModel, "embedding_dim": embDim,
				"sync_schedule": syncSched, "allowed_domains": domains, "appearance": appearance,
				"updated_at": updated, "pages": pages, "conversations_7d": convs, "escalated": escalated,
			})
		}
	}
	writeJSON(w, 200, map[string]any{"bots": bots})
}

func (s *Server) handleCreateBot(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if err := s.hooks.Quota.CheckCreateBot(r.Context(), u.WorkspaceID); err != nil {
		writeQuotaErr(w, err)
		return
	}
	var req struct {
		Name      string `json:"name"`
		Slug      string `json:"slug"`
		ChatModel string `json:"chat_model"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Name) == "" {
		writeJSON(w, 400, map[string]any{"error": "name is required"})
		return
	}
	slug := slugify(req.Slug)
	if slug == "" {
		slug = slugify(req.Name)
	}
	if req.ChatModel == "" {
		req.ChatModel = "gpt-4.1-mini"
	}
	app, _ := json.Marshal(map[string]any{
		"displayTitle":      req.Name,
		"welcomeMessage":    "Ask anything about " + req.Name + ".",
		"brandColor":        "#1D4ED8",
		"starterPrompts":    []string{"How do I get started?", "Pricing limits", "API authentication"},
		"showCitations":     true,
		"allowHumanHandoff": true,
		"whiteLabel":        true,
		"position":          "bottom-right",
		"theme":             "auto",
	})
	var defaultProvID *string
	var pid string
	if s.pool.QueryRow(r.Context(), `SELECT id::text FROM ai_providers WHERE workspace_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1`, u.WorkspaceID).Scan(&pid) == nil {
		defaultProvID = &pid
	}
	var id string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO chatbots (workspace_id, name, slug, chat_provider_id, chat_model, embedding_provider_id, appearance)
		VALUES ($1, $2, $3, $4, $5, $4, $6) RETURNING id::text
	`, u.WorkspaceID, strings.TrimSpace(req.Name), slug, defaultProvID, req.ChatModel, app).Scan(&id)
	if err != nil {
		writeJSON(w, 409, map[string]any{"error": "a chatbot with that slug already exists"})
		return
	}
	writeJSON(w, 201, map[string]any{"id": id, "slug": slug})
}

func (s *Server) handleGetBot(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := chi.URLParam(r, "id")
	var name, slug, status, chatModel, embModel, sysPrompt, syncSched, reindexStatus string
	var chatProvID, embProvID *string
	var embDim, reindexProg int
	var temp, confThresh float64
	var strict bool
	var domainsRaw, appRaw, leadRaw []byte
	var updated time.Time
	err := s.pool.QueryRow(r.Context(), `
		SELECT name, slug, status, chat_provider_id::text, chat_model, embedding_provider_id::text,
		       embedding_model, embedding_dim, system_prompt, temperature, strict_grounding,
		       confidence_threshold, sync_schedule, allowed_domains, appearance, lead_config,
		       reindex_status, reindex_progress, updated_at
		FROM chatbots WHERE id = $1 AND workspace_id = $2
	`, id, u.WorkspaceID).Scan(
		&name, &slug, &status, &chatProvID, &chatModel, &embProvID,
		&embModel, &embDim, &sysPrompt, &temp, &strict,
		&confThresh, &syncSched, &domainsRaw, &appRaw, &leadRaw,
		&reindexStatus, &reindexProg, &updated,
	)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "chatbot not found"})
		return
	}
	var domains []string
	var app, leadCfg map[string]any
	_ = json.Unmarshal(domainsRaw, &domains)
	_ = json.Unmarshal(appRaw, &app)
	_ = json.Unmarshal(leadRaw, &leadCfg)
	if domains == nil {
		domains = []string{}
	}
	writeJSON(w, 200, map[string]any{
		"bot": map[string]any{
			"id": id, "name": name, "slug": slug, "status": status,
			"chat_provider_id": chatProvID, "chat_model": chatModel,
			"embedding_provider_id": embProvID, "embedding_model": embModel, "embedding_dim": embDim,
			"system_prompt": sysPrompt, "temperature": temp, "strict_grounding": strict,
			"confidence_threshold": confThresh, "sync_schedule": syncSched,
			"allowed_domains": domains, "appearance": app, "lead_config": leadCfg,
			"reindex_status": reindexStatus, "reindex_progress": reindexProg, "updated_at": updated,
		},
	})
}

func (s *Server) handleGetBotOverview(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var convs7d, escalated, leads7d, pages, chunks, gapsOpen int
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM conversations WHERE chatbot_id = $1 AND created_at > now() - interval '7 days'`, id).Scan(&convs7d)
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM conversations WHERE chatbot_id = $1 AND status = 'escalated'`, id).Scan(&escalated)
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM leads WHERE chatbot_id = $1 AND created_at > now() - interval '7 days'`, id).Scan(&leads7d)
	_ = s.pool.QueryRow(r.Context(), `SELECT COALESCE(sum(page_count), 0), COALESCE(sum(chunk_count), 0) FROM sources WHERE chatbot_id = $1`, id).Scan(&pages, &chunks)
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM messages WHERE chatbot_id = $1 AND role = 'assistant' AND feedback = 'down' AND feedback_reviewed = false`, id).Scan(&gapsOpen)

	resolved := convs7d - escalated
	if resolved < 0 {
		resolved = 0
	}
	resRate := 100.0
	if convs7d > 0 {
		resRate = float64(resolved) / float64(convs7d) * 100.0
	}

	// Daily series (7 days)
	dailyRows, err := s.pool.Query(r.Context(), `
		SELECT to_char(d::date, 'Dy') AS label,
		       COALESCE((SELECT count(*) FROM conversations c WHERE c.chatbot_id = $1 AND c.created_at::date = d::date AND c.status <> 'escalated'), 0) AS ai_cnt,
		       COALESCE((SELECT count(*) FROM conversations c WHERE c.chatbot_id = $1 AND c.created_at::date = d::date AND c.status = 'escalated'), 0) AS esc_cnt
		FROM generate_series(current_date - 6, current_date, interval '1 day') d
		ORDER BY d ASC
	`, id)
	daily := []map[string]any{}
	if err == nil {
		for dailyRows.Next() {
			var lbl string
			var ai, esc int
			if dailyRows.Scan(&lbl, &ai, &esc) == nil {
				daily = append(daily, map[string]any{"day": lbl, "ai": ai, "escalated": esc})
			}
		}
		dailyRows.Close()
	}

	// Top knowledge gaps (downvoted or low confidence)
	gapRows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, COALESCE((SELECT u.content FROM messages u WHERE u.conversation_id = m.conversation_id AND u.role = 'user' AND u.created_at <= m.created_at ORDER BY u.created_at DESC LIMIT 1), m.content) AS question,
		       m.feedback, m.created_at
		FROM messages m
		WHERE m.chatbot_id = $1 AND m.role = 'assistant'
		  AND m.feedback_reviewed = false
		  AND (m.feedback = 'down' OR (m.rag_trace->>'confidence')::float < 0.5)
		ORDER BY m.created_at DESC
		LIMIT 5
	`, id)
	gaps := []map[string]any{}
	if err == nil {
		for gapRows.Next() {
			var mid, q string
			var fb *string
			var created time.Time
			if gapRows.Scan(&mid, &q, &fb, &created) == nil {
				gaps = append(gaps, map[string]any{"message_id": mid, "question": q, "feedback": fb, "created_at": created})
			}
		}
		gapRows.Close()
	}

	var medianMs int
	_ = s.pool.QueryRow(r.Context(), `SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::int, 340) FROM messages WHERE chatbot_id = $1 AND role = 'assistant' AND latency_ms > 0`, id).Scan(&medianMs)

	writeJSON(w, 200, map[string]any{
		"conversations_7d": convs7d,
		"resolution_rate":  resRate,
		"escalated_open":   escalated,
		"gaps_open":        len(gaps),
		"leads_7d":         leads7d,
		"pages_indexed":    pages,
		"chunks_total":     chunks,
		"median_latency_ms": medianMs,
		"daily":            daily,
		"gaps":             gaps,
	})
}

func (s *Server) handleUpdateBot(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := chi.URLParam(r, "id")
	var req map[string]any
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	if v, ok := req["name"].(string); ok && v != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET name = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["status"].(string); ok && (v == "active" || v == "paused") {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET status = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["system_prompt"].(string); ok {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET system_prompt = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["chat_model"].(string); ok && v != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET chat_model = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["chat_provider_id"].(string); ok && v != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET chat_provider_id = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["embedding_model"].(string); ok && v != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET embedding_model = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["embedding_provider_id"].(string); ok && v != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET embedding_provider_id = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["strict_grounding"].(bool); ok {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET strict_grounding = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["sync_schedule"].(string); ok && (v == "manual" || v == "daily" || v == "weekly") {
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET sync_schedule = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, v)
	}
	if v, ok := req["allowed_domains"]; ok {
		b, _ := json.Marshal(v)
		_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET allowed_domains = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, b)
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleUpdateBotAppearance(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := chi.URLParam(r, "id")
	var req map[string]any
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	b, _ := json.Marshal(req)
	_, err := s.pool.Exec(r.Context(), `UPDATE chatbots SET appearance = $3, updated_at = now() WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID, b)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"appearance": req})
}

func (s *Server) handleReindexBot(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := jobs.Enqueue(r.Context(), s.pool, "reindex.bot", "chatbot "+id, map[string]string{"chatbot_id": id}); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE chatbots SET reindex_status = 'running', reindex_progress = 5 WHERE id = $1`, id)
	writeJSON(w, 202, map[string]any{"queued": true})
}

func (s *Server) handleDeleteBot(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := chi.URLParam(r, "id")
	_, err := s.pool.Exec(r.Context(), `DELETE FROM chatbots WHERE id = $1 AND workspace_id = $2`, id, u.WorkspaceID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleListSources(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, kind, title, uri, sync_schedule, exclude_patterns, status,
		       page_count, chunk_count, added_count, modified_count, skipped_count, last_error, last_synced_at, created_at
		FROM sources WHERE chatbot_id = $1 ORDER BY created_at DESC
	`, botID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	defer rows.Close()
	list := []map[string]any{}
	for rows.Next() {
		var id, kind, title, uri, sched, status, lastErr string
		var pc, cc, ac, mc, sc int
		var exclRaw []byte
		var lastSync *time.Time
		var created time.Time
		if rows.Scan(&id, &kind, &title, &uri, &sched, &exclRaw, &status, &pc, &cc, &ac, &mc, &sc, &lastErr, &lastSync, &created) == nil {
			var excl []string
			_ = json.Unmarshal(exclRaw, &excl)
			list = append(list, map[string]any{
				"id": id, "kind": kind, "title": title, "uri": uri, "sync_schedule": sched,
				"exclude_patterns": excl, "status": status, "page_count": pc, "chunk_count": cc,
				"added_count": ac, "modified_count": mc, "skipped_count": sc,
				"last_error": lastErr, "last_synced_at": lastSync, "created_at": created,
			})
		}
	}
	writeJSON(w, 200, map[string]any{"sources": list})
}

func (s *Server) handleCreateSource(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	botID := chi.URLParam(r, "id")
	if err := s.hooks.Quota.CheckAddSource(r.Context(), u.WorkspaceID, botID); err != nil {
		writeQuotaErr(w, err)
		return
	}
	var req struct {
		Kind            string   `json:"kind"`
		Title           string   `json:"title"`
		URI             string   `json:"uri"`
		Content         string   `json:"content"`
		SyncSchedule    string   `json:"sync_schedule"`
		ExcludePatterns []string `json:"exclude_patterns"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	if req.Kind == "" {
		req.Kind = "website"
	}
	if req.SyncSchedule == "" {
		req.SyncSchedule = "daily"
	}
	if req.Title == "" {
		req.Title = req.URI
	}
	exclBytes, _ := json.Marshal(req.ExcludePatterns)
	var srcID string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, exclude_patterns, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id::text
	`, botID, req.Kind, req.Title, req.URI, req.SyncSchedule, exclBytes).Scan(&srcID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	if req.Kind == "text" && strings.TrimSpace(req.Content) != "" {
		var pageID string
		_ = s.pool.QueryRow(r.Context(), `
			INSERT INTO source_pages (source_id, chatbot_id, url, title, markdown, content_hash, http_status, diff_state, included)
			VALUES ($1, $2, $3, $4, $5, $6, 200, 'new', true) RETURNING id::text
		`, srcID, botID, "text://"+srcID[:8], req.Title, req.Content, crawler.HashContent(req.Content)).Scan(&pageID)
		n, _, _ := ingest.ReplacePageChunks(r.Context(), s.pool, botID, srcID, pageID, req.Title, "text://"+srcID[:8], req.Content, nil, "", 32)
		_, _ = s.pool.Exec(r.Context(), `UPDATE sources SET status = 'indexed', page_count = 1, chunk_count = $2, last_synced_at = now() WHERE id = $1`, srcID, n)
	} else if req.URI != "" {
		_ = jobs.Enqueue(r.Context(), s.pool, "crawl.source", req.Title, map[string]string{"source_id": srcID})
	}
	writeJSON(w, 201, map[string]any{"id": srcID})
}

func (s *Server) handleUploadSource(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	botID := chi.URLParam(r, "id")
	if err := s.hooks.Quota.CheckAddSource(r.Context(), u.WorkspaceID, botID); err != nil {
		writeQuotaErr(w, err)
		return
	}
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		writeJSON(w, 400, map[string]any{"error": "failed to parse upload (max 16MB)"})
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "file field is required"})
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 8<<20))
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": err.Error()})
		return
	}
	content := strings.TrimSpace(string(data))
	var srcID, pageID string
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, status)
		VALUES ($1, 'file', $2, $3, 'manual', 'indexed') RETURNING id::text
	`, botID, header.Filename, "file://"+header.Filename).Scan(&srcID)
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO source_pages (source_id, chatbot_id, url, title, markdown, content_hash, http_status, diff_state, included)
		VALUES ($1, $2, $3, $4, $5, $6, 200, 'new', true) RETURNING id::text
	`, srcID, botID, "file://"+header.Filename, header.Filename, content, crawler.HashContent(content)).Scan(&pageID)
	n, _, _ := ingest.ReplacePageChunks(r.Context(), s.pool, botID, srcID, pageID, header.Filename, "file://"+header.Filename, content, nil, "", 32)
	_, _ = s.pool.Exec(r.Context(), `UPDATE sources SET page_count = 1, chunk_count = $2, last_synced_at = now() WHERE id = $1`, srcID, n)
	writeJSON(w, 201, map[string]any{"id": srcID, "chunks": n})
}

func (s *Server) handleSyncSource(w http.ResponseWriter, r *http.Request) {
	srcID := chi.URLParam(r, "sourceId")
	var title string
	if err := s.pool.QueryRow(r.Context(), `SELECT title FROM sources WHERE id = $1`, srcID).Scan(&title); err != nil {
		writeJSON(w, 404, map[string]any{"error": "source not found"})
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE sources SET status = 'syncing' WHERE id = $1`, srcID)
	_ = jobs.Enqueue(r.Context(), s.pool, "crawl.source", title, map[string]string{"source_id": srcID})
	writeJSON(w, 202, map[string]any{"queued": true})
}

func (s *Server) handleUpdateSourceRules(w http.ResponseWriter, r *http.Request) {
	srcID := chi.URLParam(r, "sourceId")
	var req struct {
		ExcludePatterns []string `json:"exclude_patterns"`
		SyncSchedule    string   `json:"sync_schedule"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	exclBytes, _ := json.Marshal(req.ExcludePatterns)
	_, _ = s.pool.Exec(r.Context(), `UPDATE sources SET exclude_patterns = $2, sync_schedule = COALESCE(NULLIF($3, ''), sync_schedule) WHERE id = $1`, srcID, exclBytes, req.SyncSchedule)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleDeleteSource(w http.ResponseWriter, r *http.Request) {
	_, _ = s.pool.Exec(r.Context(), `DELETE FROM sources WHERE id = $1`, chi.URLParam(r, "sourceId"))
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleListSourcePages(w http.ResponseWriter, r *http.Request) {
	srcID := chi.URLParam(r, "sourceId")
	var srcTitle, srcURI, srcSched, srcStatus string
	var exclRaw []byte
	var skipped int
	err := s.pool.QueryRow(r.Context(), `
		SELECT title, uri, sync_schedule, status, exclude_patterns, skipped_count FROM sources WHERE id = $1
	`, srcID).Scan(&srcTitle, &srcURI, &srcSched, &srcStatus, &exclRaw, &skipped)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "source not found"})
		return
	}
	var excl []string
	_ = json.Unmarshal(exclRaw, &excl)
	if excl == nil {
		excl = []string{}
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, url, title, content_hash, http_status, diff_state, included, chunk_count, last_error, updated_at
		FROM source_pages WHERE source_id = $1 ORDER BY updated_at DESC, url ASC LIMIT 200
	`, srcID)
	pages := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var id, u, t, hash, diff, lerr string
			var code, cc int
			var inc bool
			var upd time.Time
			if rows.Scan(&id, &u, &t, &hash, &code, &diff, &inc, &cc, &lerr, &upd) == nil {
				pages = append(pages, map[string]any{
					"id": id, "url": u, "title": t, "content_hash": hash, "http_status": code,
					"diff_state": diff, "included": inc, "chunk_count": cc, "last_error": lerr, "updated_at": upd,
				})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{
		"source": map[string]any{
			"id": srcID, "title": srcTitle, "uri": srcURI, "sync_schedule": srcSched,
			"status": srcStatus, "exclude_patterns": excl, "skipped_count": skipped,
		},
		"pages": pages,
	})
}

func (s *Server) handleTogglePage(w http.ResponseWriter, r *http.Request) {
	pageID := chi.URLParam(r, "pageId")
	var req struct {
		Included bool `json:"included"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	state := "unchanged"
	if !req.Included {
		state = "excluded"
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE source_pages SET included = $2, diff_state = $3, updated_at = now() WHERE id = $1`, pageID, req.Included, state)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleListPageChunks(w http.ResponseWriter, r *http.Request) {
	pageID := chi.URLParam(r, "pageId")
	var u, t, hash string
	var inc bool
	_ = s.pool.QueryRow(r.Context(), `SELECT url, title, content_hash, included FROM source_pages WHERE id = $1`, pageID).Scan(&u, &t, &hash, &inc)
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, chunk_index, content, token_count FROM chunks WHERE page_id = $1 ORDER BY chunk_index ASC
	`, pageID)
	chunks := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var id, content string
			var idx, tok int
			if rows.Scan(&id, &idx, &content, &tok) == nil {
				chunks = append(chunks, map[string]any{"id": id, "index": idx, "content": content, "tokens": tok})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{"page": map[string]any{"url": u, "title": t, "content_hash": hash, "included": inc}, "chunks": chunks})
}

func (s *Server) handleRecrawlPage(w http.ResponseWriter, r *http.Request) {
	pageID := chi.URLParam(r, "pageId")
	var srcID, botID, u string
	if err := s.pool.QueryRow(r.Context(), `SELECT source_id::text, chatbot_id::text, url FROM source_pages WHERE id = $1`, pageID).Scan(&srcID, &botID, &u); err != nil {
		writeJSON(w, 404, map[string]any{"error": "page not found"})
		return
	}
	_ = jobs.Enqueue(r.Context(), s.pool, "crawl.source", "re-crawl "+u, map[string]string{"source_id": srcID})
	writeJSON(w, 202, map[string]any{"queued": true})
}

func (s *Server) handleListQA(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, question, answer, hits, active, updated_at FROM qa_entries WHERE chatbot_id = $1 ORDER BY hits DESC, updated_at DESC
	`, botID)
	items := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var id, q, a string
			var hits int
			var act bool
			var upd time.Time
			if rows.Scan(&id, &q, &a, &hits, &act, &upd) == nil {
				items = append(items, map[string]any{"id": id, "question": q, "answer": a, "hits": hits, "active": act, "updated_at": upd})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{"qa": items})
}

func (s *Server) handleCreateQA(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	var req struct {
		Question  string `json:"question"`
		Answer    string `json:"answer"`
		MessageID string `json:"message_id"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Question) == "" || strings.TrimSpace(req.Answer) == "" {
		writeJSON(w, 400, map[string]any{"error": "question and answer are required"})
		return
	}
	var id string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO qa_entries (chatbot_id, question, answer) VALUES ($1, $2, $3) RETURNING id::text
	`, botID, req.Question, req.Answer).Scan(&id)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	if req.MessageID != "" {
		_, _ = s.pool.Exec(r.Context(), `UPDATE messages SET feedback_reviewed = true WHERE id = $1`, req.MessageID)
	}
	writeJSON(w, 201, map[string]any{"id": id})
}

func (s *Server) handleUpdateQA(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Question string `json:"question"`
		Answer   string `json:"answer"`
		Active   *bool  `json:"active"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	_, _ = s.pool.Exec(r.Context(), `
		UPDATE qa_entries SET question = $2, answer = $3, active = $4, updated_at = now() WHERE id = $1
	`, chi.URLParam(r, "qaId"), req.Question, req.Answer, active)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleDeleteQA(w http.ResponseWriter, r *http.Request) {
	_, _ = s.pool.Exec(r.Context(), `DELETE FROM qa_entries WHERE id = $1`, chi.URLParam(r, "qaId"))
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleExportQACSV(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	w.Header().Set("Content-Type", "text/csv")
	w.Header().Set("Content-Disposition", "attachment; filename=qa-entries.csv")
	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"question", "answer", "hits", "active"})
	rows, err := s.pool.Query(r.Context(), `SELECT question, answer, hits, active FROM qa_entries WHERE chatbot_id = $1`, botID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var q, a string
			var hits int
			var act bool
			if rows.Scan(&q, &a, &hits, &act) == nil {
				actS := "false"
				if act {
					actS = "true"
				}
				_ = cw.Write([]string{q, a, intToStr(hits), actS})
			}
		}
	}
	cw.Flush()
}

func (s *Server) handleListFeedback(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	rows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, COALESCE((SELECT u.content FROM messages u WHERE u.conversation_id = m.conversation_id AND u.role = 'user' AND u.created_at <= m.created_at ORDER BY u.created_at DESC LIMIT 1), m.content) AS question,
		       m.feedback, COALESCE((m.rag_trace->>'confidence')::float, 0), m.created_at
		FROM messages m
		WHERE m.chatbot_id = $1 AND m.role = 'assistant' AND m.feedback_reviewed = false
		  AND (m.feedback = 'down' OR (m.rag_trace->>'confidence')::float < 0.5)
		ORDER BY m.created_at DESC LIMIT 50
	`, botID)
	items := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var id, q string
			var fb *string
			var conf float64
			var created time.Time
			if rows.Scan(&id, &q, &fb, &conf, &created) == nil {
				items = append(items, map[string]any{"message_id": id, "question": q, "feedback": fb, "confidence": conf, "created_at": created})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{"items": items})
}

func (s *Server) handleDismissFeedback(w http.ResponseWriter, r *http.Request) {
	_, _ = s.pool.Exec(r.Context(), `UPDATE messages SET feedback_reviewed = true WHERE id = $1`, chi.URLParam(r, "msgId"))
	writeJSON(w, 200, map[string]any{"ok": true})
}

func intToStr(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}
