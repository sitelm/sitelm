package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/inbox"
	"github.com/sitelm/sitelm/internal/jobs"
	"github.com/sitelm/sitelm/pkg/ext"
	"github.com/sitelm/sitelm/pkg/providers"
	"github.com/sitelm/sitelm/internal/rag"
)

func extractOriginHost(r *http.Request) string {
	for _, hdr := range []string{"Origin", "Referer"} {
		raw := strings.TrimSpace(r.Header.Get(hdr))
		if raw == "" {
			continue
		}
		if u, err := url.Parse(raw); err == nil && u.Hostname() != "" {
			return strings.ToLower(u.Hostname())
		}
	}
	return ""
}

func (s *Server) handlePublicBotConfig(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	var id, workspaceID, name, status string
	var appRaw, leadRaw, domRaw []byte
	var pages int
	err := s.pool.QueryRow(r.Context(), `
		SELECT b.id::text, b.workspace_id::text, b.name, b.status, b.appearance, b.lead_config, b.allowed_domains,
		       COALESCE((SELECT sum(page_count) FROM sources WHERE chatbot_id = b.id), 0)
		FROM chatbots b WHERE b.slug = $1
	`, slug).Scan(&id, &workspaceID, &name, &status, &appRaw, &leadRaw, &domRaw, &pages)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "chatbot not found"})
		return
	}
	var app, leadCfg map[string]any
	var domains []string
	_ = json.Unmarshal(appRaw, &app)
	_ = json.Unmarshal(leadRaw, &leadCfg)
	_ = json.Unmarshal(domRaw, &domains)
	if app == nil {
		app = map[string]any{}
	}
	if s.hooks.OnPublicBotConfig != nil {
		s.hooks.OnPublicBotConfig(r.Context(), workspaceID, id, slug, extractOriginHost(r), app)
	}
	writeJSON(w, 200, map[string]any{
		"id":              id,
		"name":            name,
		"slug":            slug,
		"status":          status,
		"pages_indexed":   pages,
		"appearance":      app,
		"lead_config":     leadCfg,
		"allowed_domains": domains,
	})
}

func (s *Server) getBotLLMAndEmbed(ctx context.Context, botID string) (
	chatClient providers.Client, chatKind, chatModel string,
	embedClient providers.Client, embedModel string,
	sysPrompt string, temp float64, strict bool, confThresh float64, managed bool,
) {
	var workspaceID string
	var chatProvID, embProvID *string
	_ = s.pool.QueryRow(ctx, `
		SELECT workspace_id::text, chat_provider_id::text, chat_model, embedding_provider_id::text, embedding_model,
		       system_prompt, temperature, strict_grounding, confidence_threshold
		FROM chatbots WHERE id = $1
	`, botID).Scan(&workspaceID, &chatProvID, &chatModel, &embProvID, &embedModel, &sysPrompt, &temp, &strict, &confThresh)
	if chatProvID != nil && *chatProvID != "" {
		if cl, k, _, err := s.resolveProviderClient(ctx, *chatProvID); err == nil {
			chatClient, chatKind = cl, k
		}
	}
	if chatClient == nil {
		if cl, k, m, mgd, ok := s.hooks.LLM.ResolveChat(ctx, workspaceID, botID, chatModel); ok {
			chatClient, chatKind, chatModel, managed = cl, k, m, mgd
		}
	}
	if embProvID != nil && *embProvID != "" {
		if cl, _, _, err := s.resolveProviderClient(ctx, *embProvID); err == nil {
			embedClient = cl
		}
	}
	if embedClient == nil {
		if cl, m, ok := s.hooks.LLM.ResolveEmbed(ctx, workspaceID, botID, embedModel); ok {
			embedClient, embedModel = cl, m
		}
	}
	return
}

func buildGroundedReply(query string, ret rag.RetrievalResult, strict bool, confThresh float64) string {
	if len(ret.Citations) == 0 || (strict && ret.Trace.Confidence < confThresh) {
		return "I could not find a verified answer for that in our documentation. I would rather connect you with our team than guess — click **Talk to a person** below or leave your email for a follow-up."
	}
	// Synthesize concise grounded answer directly from the highest-ranked retrieved chunks
	top := ret.Trace.Chunks[0]
	var sb strings.Builder
	sb.WriteString(strings.TrimSpace(top.Excerpt))
	sb.WriteString(fmt.Sprintf(" [%d]", top.Rank))
	if len(ret.Trace.Chunks) > 1 {
		second := ret.Trace.Chunks[1]
		if second.Kind == "chunk" {
			sb.WriteString("\n\nRelated detail: ")
			sb.WriteString(strings.TrimSpace(second.Excerpt))
			sb.WriteString(fmt.Sprintf(" [%d]", second.Rank))
		}
	}
	return sb.String()
}

func (s *Server) handlePublicChatStream(w http.ResponseWriter, r *http.Request) {
	if !s.checkRateLimit("pub:"+r.RemoteAddr, s.cfg.RateLimitPerMin) {
		writeJSON(w, 429, map[string]any{"error": "rate limit reached (20 messages/min). Please wait a moment and retry."})
		return
	}
	slug := chi.URLParam(r, "slug")
	var workspaceID, botID, status string
	if err := s.pool.QueryRow(r.Context(), `SELECT workspace_id::text, id::text, status FROM chatbots WHERE slug = $1`, slug).Scan(&workspaceID, &botID, &status); err != nil {
		writeJSON(w, 404, map[string]any{"error": "chatbot not found"})
		return
	}
	if status == "paused" {
		writeJSON(w, 503, map[string]any{"error": "this chatbot is currently paused by its owner"})
		return
	}
	if err := s.hooks.Quota.CheckChatMessage(r.Context(), workspaceID, botID); err != nil {
		writeQuotaErr(w, err)
		return
	}
	var req struct {
		ConversationID string `json:"conversation_id"`
		Message        string `json:"message"`
		Channel        string `json:"channel"`
		PageURL        string `json:"page_url"`
		VisitorName    string `json:"visitor_name"`
		VisitorEmail   string `json:"visitor_email"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Message) == "" {
		writeJSON(w, 400, map[string]any{"error": "message is required"})
		return
	}
	if req.Channel == "" {
		req.Channel = "widget"
	}

	convID := req.ConversationID
	convMode := "ai"
	if convID != "" {
		err := s.pool.QueryRow(r.Context(), `SELECT mode FROM conversations WHERE id = $1 AND chatbot_id = $2`, convID, botID).Scan(&convMode)
		if err != nil {
			convID = ""
		}
	}
	if convID == "" {
		_ = s.pool.QueryRow(r.Context(), `
			INSERT INTO conversations (chatbot_id, channel, mode, status, visitor_name, visitor_email, page_url, user_agent)
			VALUES ($1, $2, 'ai', 'open', $3, $4, $5, $6) RETURNING id::text
		`, botID, req.Channel, req.VisitorName, req.VisitorEmail, req.PageURL, r.UserAgent()).Scan(&convID)
	}

	// Store user message
	var userMsgID string
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO messages (conversation_id, chatbot_id, role, content)
		VALUES ($1, $2, 'user', $3) RETURNING id::text
	`, convID, botID, req.Message).Scan(&userMsgID)
	_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET last_message_at = now() WHERE id = $1`, convID)
	s.hub.Publish(botID, convID, inbox.Event{
		Type: "message", ConversationID: convID,
		Payload: map[string]any{"id": userMsgID, "role": "user", "content": req.Message},
	})

	// Setup SSE response
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeJSON(w, 500, map[string]any{"error": "streaming unsupported"})
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	sendSSE := func(evType string, data any) {
		b, _ := json.Marshal(data)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", evType, b)
		flusher.Flush()
	}

	sendSSE("meta", map[string]any{"conversation_id": convID, "mode": convMode})

	// If a human agent has taken over, don't generate an AI reply
	if convMode == "human" {
		sendSSE("done", map[string]any{"mode": "human", "message": "A human agent is handling this conversation."})
		return
	}

	tStart := time.Now()
	chatClient, chatKind, chatModel, embedClient, embedModel, sysPrompt, temp, strict, confThresh, managed := s.getBotLLMAndEmbed(r.Context(), botID)
	ret, _ := rag.Retrieve(r.Context(), s.pool, botID, req.Message, embedClient, embedModel, 5)
	sendSSE("citations", map[string]any{"citations": ret.Citations, "trace": ret.Trace})

	var full strings.Builder
	var usage providers.Usage
	streamedViaLLM := false

	if chatClient != nil && chatModel != "" {
		msgs := []providers.Message{
			{Role: "system", Content: sysPrompt + "\n\nReference documentation:\n" + ret.Context},
			{Role: "user", Content: req.Message},
		}
		if strict && (len(ret.Citations) == 0 || ret.Trace.Confidence < confThresh) {
			fallback := buildGroundedReply(req.Message, ret, strict, confThresh)
			full.WriteString(fallback)
			sendSSE("delta", map[string]any{"content": fallback})
			streamedViaLLM = true
		} else if u, err := chatClient.ChatStream(r.Context(), providers.ChatRequest{
			Model: chatModel, Messages: msgs, Temperature: temp,
		}, func(chunk string) error {
			full.WriteString(chunk)
			sendSSE("delta", map[string]any{"content": chunk})
			return nil
		}); err == nil {
			usage = u
			streamedViaLLM = true
		}
	}

	if !streamedViaLLM {
		reply := buildGroundedReply(req.Message, ret, strict, confThresh)
		words := strings.Fields(reply)
		for i, wd := range words {
			piece := wd
			if i > 0 {
				piece = " " + wd
			}
			full.WriteString(piece)
			sendSSE("delta", map[string]any{"content": piece})
			time.Sleep(18 * time.Millisecond)
		}
		usage.PromptTokens = len(ret.Context)/4 + len(req.Message)/4
		usage.CompletionTokens = len(reply) / 4
	}

	latency := int(time.Since(tStart).Milliseconds())
	cost := providers.EstimateCostUSD(chatKind, chatModel, usage.PromptTokens, usage.CompletionTokens)
	citeRaw, _ := json.Marshal(ret.Citations)
	traceRaw, _ := json.Marshal(ret.Trace)

	var asstMsgID string
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO messages (conversation_id, chatbot_id, role, content, citations, rag_trace, prompt_tokens, completion_tokens, latency_ms, cost_usd, provider_name, model_name)
		VALUES ($1, $2, 'assistant', $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id::text
	`, convID, botID, full.String(), citeRaw, traceRaw, usage.PromptTokens, usage.CompletionTokens, latency, cost, chatKind, chatModel).Scan(&asstMsgID)
	_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET last_confidence = $2, last_message_at = now() WHERE id = $1`, convID, ret.Trace.Confidence)

	s.hub.Publish(botID, convID, inbox.Event{
		Type: "message", ConversationID: convID,
		Payload: map[string]any{"id": asstMsgID, "role": "assistant", "content": full.String(), "citations": ret.Citations},
	})
	s.hooks.Meter.RecordChatUsage(r.Context(), ext.UsageEvent{
		WorkspaceID:      workspaceID,
		ChatbotID:        botID,
		Channel:          req.Channel,
		Provider:         chatKind,
		Model:            chatModel,
		PromptTokens:     usage.PromptTokens,
		CompletionTokens: usage.CompletionTokens,
		CostUSD:          cost,
		Managed:          managed,
	})
	sendSSE("done", map[string]any{
		"message_id": asstMsgID, "conversation_id": convID,
		"latency_ms": latency, "confidence": ret.Trace.Confidence,
	})
}

func (s *Server) handlePublicLead(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	var botID string
	if err := s.pool.QueryRow(r.Context(), `SELECT id::text FROM chatbots WHERE slug = $1`, slug).Scan(&botID); err != nil {
		writeJSON(w, 404, map[string]any{"error": "chatbot not found"})
		return
	}
	var req struct {
		ConversationID string `json:"conversation_id"`
		Name           string `json:"name"`
		Email          string `json:"email"`
		PageURL        string `json:"page_url"`
		Summary        string `json:"summary"`
	}
	if err := decodeJSON(r, &req); err != nil || !strings.Contains(req.Email, "@") {
		writeJSON(w, 400, map[string]any{"error": "a valid email address is required"})
		return
	}
	var convArg any
	if req.ConversationID != "" {
		convArg = req.ConversationID
		_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET visitor_name = $2, visitor_email = $3 WHERE id = $1`, req.ConversationID, req.Name, req.Email)
	}
	var id string
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO leads (chatbot_id, conversation_id, name, email, page_url, summary, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'new') RETURNING id::text
	`, botID, convArg, req.Name, req.Email, req.PageURL, req.Summary).Scan(&id)
	writeJSON(w, 201, map[string]any{"id": id})
}

func (s *Server) handlePublicEscalate(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	var botID string
	if err := s.pool.QueryRow(r.Context(), `SELECT id::text FROM chatbots WHERE slug = $1`, slug).Scan(&botID); err != nil {
		writeJSON(w, 404, map[string]any{"error": "chatbot not found"})
		return
	}
	var req struct {
		ConversationID string `json:"conversation_id"`
		Reason         string `json:"reason"`
	}
	_ = decodeJSON(r, &req)
	if req.Reason == "" {
		req.Reason = "Visitor clicked Talk to a person"
	}
	_, _ = s.pool.Exec(r.Context(), `
		UPDATE conversations SET status = 'escalated', escalation_reason = $2, last_message_at = now()
		WHERE id = $1 AND chatbot_id = $3
	`, req.ConversationID, req.Reason, botID)
	s.hub.Publish(botID, req.ConversationID, inbox.Event{
		Type: "escalated", ConversationID: req.ConversationID,
		Payload: map[string]any{"reason": req.Reason},
	})
	_ = jobs.Enqueue(r.Context(), s.pool, "webhook.deliver", "conversation.escalated", map[string]any{
		"chatbot_id": botID, "event": "conversation.escalated", "url": "https://example.invalid/webhook",
		"data": map[string]any{"conversation_id": req.ConversationID, "reason": req.Reason},
	})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handlePublicFeedback(w http.ResponseWriter, r *http.Request) {
	msgID := chi.URLParam(r, "msgId")
	var req struct {
		Feedback string `json:"feedback"`
	}
	if err := decodeJSON(r, &req); err != nil || (req.Feedback != "up" && req.Feedback != "down") {
		writeJSON(w, 400, map[string]any{"error": "feedback must be up or down"})
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE messages SET feedback = $2 WHERE id = $1`, msgID, req.Feedback)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handlePublicConvStream(w http.ResponseWriter, r *http.Request) {
	convID := chi.URLParam(r, "convId")
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	ch, unsub := s.hub.SubscribeConv(convID)
	defer unsub()
	fmt.Fprintf(w, "event: ready\ndata: {\"ok\":true}\n\n")
	flusher.Flush()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg := <-ch:
			fmt.Fprintf(w, "data: %s\n\n", msg)
			flusher.Flush()
		}
	}
}

func (s *Server) handleListConversations(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	filter := r.URL.Query().Get("status")
	query := `
		SELECT c.id::text, c.channel, c.mode, c.status, c.visitor_name, c.visitor_email, c.page_url,
		       c.user_agent, COALESCE(c.last_confidence, 0), c.escalation_reason, c.last_message_at,
		       COALESCE((SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1), '')
		FROM conversations c
		WHERE c.chatbot_id = $1`
	if filter == "escalated" || filter == "open" || filter == "resolved" {
		query += ` AND c.status = '` + filter + `'`
	}
	query += ` ORDER BY c.last_message_at DESC LIMIT 50`
	rows, err := s.pool.Query(r.Context(), query, botID)
	items := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var id, ch, mode, st, vname, vemail, purl, ua, reason, preview string
			var conf float64
			var lastAt time.Time
			if rows.Scan(&id, &ch, &mode, &st, &vname, &vemail, &purl, &ua, &conf, &reason, &lastAt, &preview) == nil {
				items = append(items, map[string]any{
					"id": id, "channel": ch, "mode": mode, "status": st,
					"visitor_name": vname, "visitor_email": vemail, "page_url": purl,
					"user_agent": ua, "last_confidence": conf, "escalation_reason": reason,
					"last_message_at": lastAt, "preview": preview,
				})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{"conversations": items})
}

func (s *Server) handleGetConversation(w http.ResponseWriter, r *http.Request) {
	convID := chi.URLParam(r, "convId")
	var id, ch, mode, st, vname, vemail, purl, ua, reason string
	var conf float64
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, channel, mode, status, visitor_name, visitor_email, page_url, user_agent, COALESCE(last_confidence, 0), escalation_reason
		FROM conversations WHERE id = $1
	`, convID).Scan(&id, &ch, &mode, &st, &vname, &vemail, &purl, &ua, &conf, &reason)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "conversation not found"})
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, role, content, citations, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC
	`, convID)
	msgs := []map[string]any{}
	if err == nil {
		for rows.Next() {
			var mid, role, content string
			var citeRaw []byte
			var cat time.Time
			if rows.Scan(&mid, &role, &content, &citeRaw, &cat) == nil {
				var cites []any
				_ = json.Unmarshal(citeRaw, &cites)
				msgs = append(msgs, map[string]any{"id": mid, "role": role, "content": content, "citations": cites, "created_at": cat})
			}
		}
		rows.Close()
	}
	writeJSON(w, 200, map[string]any{
		"conversation": map[string]any{
			"id": id, "channel": ch, "mode": mode, "status": st,
			"visitor_name": vname, "visitor_email": vemail, "page_url": purl,
			"user_agent": ua, "last_confidence": conf, "escalation_reason": reason,
		},
		"messages": msgs,
	})
}

func (s *Server) handleTakeover(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	botID, convID := chi.URLParam(r, "id"), chi.URLParam(r, "convId")
	_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET mode = 'human', assigned_user_id = $2 WHERE id = $1`, convID, u.ID)
	s.hub.Publish(botID, convID, inbox.Event{Type: "mode", ConversationID: convID, Payload: map[string]any{"mode": "human", "agent_name": u.Name}})
	writeJSON(w, 200, map[string]any{"ok": true, "mode": "human"})
}

func (s *Server) handleAgentReply(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	botID, convID := chi.URLParam(r, "id"), chi.URLParam(r, "convId")
	var req struct {
		Content string `json:"content"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Content) == "" {
		writeJSON(w, 400, map[string]any{"error": "content is required"})
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET mode = 'human', assigned_user_id = $2, last_message_at = now() WHERE id = $1`, convID, u.ID)
	var msgID string
	_ = s.pool.QueryRow(r.Context(), `
		INSERT INTO messages (conversation_id, chatbot_id, role, content, provider_name)
		VALUES ($1, $2, 'agent', $3, $4) RETURNING id::text
	`, convID, botID, req.Content, u.Name).Scan(&msgID)
	s.hub.Publish(botID, convID, inbox.Event{
		Type: "message", ConversationID: convID,
		Payload: map[string]any{"id": msgID, "role": "agent", "content": req.Content, "agent_name": u.Name},
	})
	writeJSON(w, 201, map[string]any{"id": msgID})
}

func (s *Server) handleResolveConversation(w http.ResponseWriter, r *http.Request) {
	botID, convID := chi.URLParam(r, "id"), chi.URLParam(r, "convId")
	_, _ = s.pool.Exec(r.Context(), `UPDATE conversations SET status = 'resolved', mode = 'ai' WHERE id = $1`, convID)
	s.hub.Publish(botID, convID, inbox.Event{Type: "resolved", ConversationID: convID, Payload: map[string]any{"status": "resolved"}})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleInboxStream(w http.ResponseWriter, r *http.Request) {
	botID := chi.URLParam(r, "id")
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	ch, unsub := s.hub.SubscribeBot(botID)
	defer unsub()
	fmt.Fprintf(w, "event: ready\ndata: {\"ok\":true}\n\n")
	flusher.Flush()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg := <-ch:
			fmt.Fprintf(w, "data: %s\n\n", msg)
			flusher.Flush()
		}
	}
}

func (s *Server) handleOpenAICompat(w http.ResponseWriter, r *http.Request) {
	hdr := r.Header.Get("Authorization")
	if !strings.HasPrefix(hdr, "Bearer ") {
		writeJSON(w, 401, map[string]any{"error": map[string]any{"message": "missing Bearer API key"}})
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(hdr, "Bearer "))
	var workspaceID, botID, keyID string
	err := s.pool.QueryRow(r.Context(), `
		SELECT b.workspace_id::text, k.chatbot_id::text, k.id::text
		FROM api_keys k
		JOIN chatbots b ON b.id = k.chatbot_id
		WHERE k.key_hash = $1 AND k.revoked_at IS NULL
	`, auth.HashToken(token)).Scan(&workspaceID, &botID, &keyID)
	if err != nil {
		writeJSON(w, 401, map[string]any{"error": map[string]any{"message": "invalid or revoked API key"}})
		return
	}
	if err := s.hooks.Quota.CheckChatMessage(r.Context(), workspaceID, botID); err != nil {
		writeQuotaErr(w, err)
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE api_keys SET last_used_at = now() WHERE id = $1`, keyID)

	var req struct {
		Messages []providers.Message `json:"messages"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.Messages) == 0 {
		writeJSON(w, 400, map[string]any{"error": map[string]any{"message": "messages array required"}})
		return
	}
	lastQ := req.Messages[len(req.Messages)-1].Content
	chatClient, chatKind, chatModel, embedClient, embedModel, sysPrompt, temp, strict, confThresh, managed := s.getBotLLMAndEmbed(r.Context(), botID)
	ret, _ := rag.Retrieve(r.Context(), s.pool, botID, lastQ, embedClient, embedModel, 5)
	answer := buildGroundedReply(lastQ, ret, strict, confThresh)
	var usage providers.Usage
	if chatClient != nil && chatModel != "" {
		if resp, err := chatClient.Chat(r.Context(), providers.ChatRequest{
			Model: chatModel,
			Messages: []providers.Message{
				{Role: "system", Content: sysPrompt + "\n\nReference:\n" + ret.Context},
				{Role: "user", Content: lastQ},
			},
			Temperature: temp,
		}); err == nil {
			answer = resp.Content
			usage = resp.Usage
		}
	}
	s.hooks.Meter.RecordChatUsage(r.Context(), ext.UsageEvent{
		WorkspaceID:      workspaceID,
		ChatbotID:        botID,
		Channel:          "api",
		Provider:         chatKind,
		Model:            chatModel,
		PromptTokens:     usage.PromptTokens,
		CompletionTokens: usage.CompletionTokens,
		CostUSD:          providers.EstimateCostUSD(chatKind, chatModel, usage.PromptTokens, usage.CompletionTokens),
		Managed:          managed,
	})
	writeJSON(w, 200, map[string]any{
		"id":      "chatcmpl-sitelm",
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   chatKind + "/" + chatModel,
		"choices": []map[string]any{{
			"index":         0,
			"message":       map[string]any{"role": "assistant", "content": answer},
			"finish_reason": "stop",
		}},
		"usage": usage,
		"citations": ret.Citations,
	})
}
