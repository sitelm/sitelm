package httpapi

import (
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/jobs"
)

func (s *Server) createSessionAndToken(w http.ResponseWriter, r *http.Request, userID string) (string, error) {
	raw, err := auth.RandomToken(32)
	if err != nil {
		return "", err
	}
	tokenHash := auth.HashToken(raw)
	exp := time.Now().Add(30 * 24 * time.Hour)
	_, err = s.pool.Exec(r.Context(), `
		INSERT INTO sessions (user_id, token_hash, user_agent, ip_address, expires_at)
		VALUES ($1, $2, $3, $4, $5)
	`, userID, tokenHash, r.UserAgent(), r.RemoteAddr, exp)
	if err != nil {
		return "", err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    raw,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.cfg.SecureCookies,
		Expires:  exp,
	})
	return raw, nil
}

func (s *Server) createSession(w http.ResponseWriter, r *http.Request, userID string) error {
	_, err := s.createSessionAndToken(w, r, userID)
	return err
}

func (s *Server) handoffURL(rawToken, nextPath string) string {
	if nextPath == "" || !strings.HasPrefix(nextPath, "/") || strings.HasPrefix(nextPath, "//") {
		nextPath = "/"
	}
	q := url.Values{}
	q.Set("token", rawToken)
	q.Set("next", nextPath)
	return strings.TrimRight(s.cfg.AppURL, "/") + "/api/auth/handoff?" + q.Encode()
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	var count int
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM users`).Scan(&count)
	publicSignup := s.hooks.Capabilities(r.Context(), nil).PublicSignup
	writeJSON(w, 200, map[string]any{
		"needs_setup":   count == 0 && !publicSignup,
		"public_signup": publicSignup,
		"app_url":       s.cfg.AppURL,
	})
}

func (s *Server) handleAuthSetup(w http.ResponseWriter, r *http.Request) {
	var count int
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM users`).Scan(&count)
	if count > 0 {
		writeJSON(w, 409, map[string]any{"error": "workspace is already initialized"})
		return
	}
	var req struct {
		Name          string `json:"name"`
		Email         string `json:"email"`
		Password      string `json:"password"`
		WorkspaceName string `json:"workspace_name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Name == "" || req.Email == "" || len(req.Password) < 8 {
		writeJSON(w, 400, map[string]any{"error": "name, valid email, and password (8+ chars) are required"})
		return
	}
	if req.WorkspaceName == "" {
		req.WorkspaceName = "Default Workspace"
	}
	pwHash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "failed to hash password"})
		return
	}
	var wsID, userID string
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	defer tx.Rollback(r.Context())
	slug := slugify(req.WorkspaceName)
	if slug == "" {
		slug = "workspace"
	}
	if err := tx.QueryRow(r.Context(), `INSERT INTO workspaces (name, slug) VALUES ($1, $2) RETURNING id::text`, req.WorkspaceName, slug).Scan(&wsID); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO users (workspace_id, name, email, password_hash, role)
		VALUES ($1, $2, $3, $4, 'owner') RETURNING id::text
	`, wsID, req.Name, req.Email, pwHash).Scan(&userID); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	_ = s.createSession(w, r, userID)
	writeJSON(w, 201, map[string]any{
		"user": AuthUser{ID: userID, WorkspaceID: wsID, Name: req.Name, Email: req.Email, Role: "owner", Theme: "system"},
	})
}

func (s *Server) handleAuthSignup(w http.ResponseWriter, r *http.Request) {
	if !s.hooks.Capabilities(r.Context(), nil).PublicSignup {
		writeJSON(w, 403, map[string]any{"error": "public signup is disabled on this self-hosted instance"})
		return
	}
	var req struct {
		Name          string `json:"name"`
		Email         string `json:"email"`
		Password      string `json:"password"`
		WorkspaceName string `json:"workspace_name"`
		Plan          string `json:"plan"`
		WebsiteURL    string `json:"website_url"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.WorkspaceName = strings.TrimSpace(req.WorkspaceName)
	req.Name = strings.TrimSpace(req.Name)
	req.WebsiteURL = strings.TrimSpace(req.WebsiteURL)
	if req.Email == "" || !strings.Contains(req.Email, "@") || len(req.Password) < 8 || req.WorkspaceName == "" {
		writeJSON(w, 400, map[string]any{"error": "company or agency name, valid work email, and password (8+ characters) are required"})
		return
	}
	if req.Name == "" {
		if req.WorkspaceName != "" {
			req.Name = req.WorkspaceName
		} else {
			req.Name = strings.Split(req.Email, "@")[0]
		}
	}

	var existing int
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE email = $1`, req.Email).Scan(&existing)
	if existing > 0 {
		writeJSON(w, 409, map[string]any{"error": "This work email already belongs to a workspace. Sign in to open your workspace."})
		return
	}

	pwHash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "failed to hash password"})
		return
	}

	baseSlug := slugify(req.WorkspaceName)
	if baseSlug == "" {
		baseSlug = "workspace"
	}
	slug := baseSlug
	var slugTaken int
	_ = s.pool.QueryRow(r.Context(), `SELECT count(*) FROM workspaces WHERE slug = $1`, slug).Scan(&slugTaken)
	if slugTaken > 0 {
		suffixBytes, _ := auth.RandomToken(2)
		if len(suffixBytes) > 4 {
			slug = baseSlug + "-" + strings.ToLower(suffixBytes[:4])
		} else {
			slug = baseSlug + "-" + hex.EncodeToString([]byte(req.Email)[:2])
		}
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	defer tx.Rollback(r.Context())

	var wsID, userID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO workspaces (name, slug) VALUES ($1, $2) RETURNING id::text
	`, req.WorkspaceName, slug).Scan(&wsID); err != nil {
		writeJSON(w, 500, map[string]any{"error": "could not create workspace"})
		return
	}
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO users (workspace_id, name, email, password_hash, role)
		VALUES ($1, $2, $3, $4, 'owner') RETURNING id::text
	`, wsID, req.Name, req.Email, pwHash).Scan(&userID); err != nil {
		writeJSON(w, 409, map[string]any{"error": "This work email already belongs to a workspace. Sign in to open your workspace."})
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}

	if s.hooks.OnWorkspaceCreated != nil {
		s.hooks.OnWorkspaceCreated(r.Context(), wsID, userID, req.Plan, req.WebsiteURL)
	}

	botID := ""
	nextPath := "/"
	if strings.HasPrefix(req.WebsiteURL, "http://") || strings.HasPrefix(req.WebsiteURL, "https://") {
		appBytes, _ := json.Marshal(map[string]any{
			"displayTitle":      "Docs Assistant",
			"welcomeMessage":    "Ask anything about our documentation.",
			"brandColor":        "#1D4ED8",
			"starterPrompts":    []string{"How do I get started?", "Pricing & plans", "Contact support"},
			"showCitations":     true,
			"allowHumanHandoff": true,
			"whiteLabel":        true,
			"position":          "bottom-right",
			"theme":             "auto",
		})
		botSlug := slugify("docs-" + slug)
		if err := s.pool.QueryRow(r.Context(), `
			INSERT INTO chatbots (workspace_id, name, slug, chat_model, appearance)
			VALUES ($1, 'Docs Assistant', $2, 'gpt-4.1-mini', $3) RETURNING id::text
		`, wsID, botSlug, appBytes).Scan(&botID); err == nil && botID != "" {
			var srcID string
			if err := s.pool.QueryRow(r.Context(), `
				INSERT INTO sources (chatbot_id, kind, title, uri, sync_schedule, exclude_patterns, status)
				VALUES ($1, 'website', $2, $2, 'daily', '[]'::jsonb, 'pending') RETURNING id::text
			`, botID, req.WebsiteURL).Scan(&srcID); err == nil && srcID != "" {
				_ = jobs.Enqueue(r.Context(), s.pool, "crawl.source", req.WebsiteURL, map[string]string{"source_id": srcID})
			}
			nextPath = "/bots/" + botID
		}
	}

	rawToken, err := s.createSessionAndToken(w, r, userID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "failed to create session"})
		return
	}
	writeJSON(w, 201, map[string]any{
		"user":        AuthUser{ID: userID, WorkspaceID: wsID, Name: req.Name, Email: req.Email, Role: "owner", Theme: "system"},
		"bot_id":      botID,
		"handoff_url": s.handoffURL(rawToken, nextPath),
	})
}

func (s *Server) handleAuthHandoff(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	nextPath := strings.TrimSpace(r.URL.Query().Get("next"))
	if nextPath == "" || !strings.HasPrefix(nextPath, "/") || strings.HasPrefix(nextPath, "//") {
		nextPath = "/"
	}
	if token == "" {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	var exp time.Time
	err := s.pool.QueryRow(r.Context(), `
		SELECT expires_at FROM sessions WHERE token_hash = $1 AND expires_at > now()
	`, auth.HashToken(token)).Scan(&exp)
	if err != nil {
		http.Redirect(w, r, "/login", http.StatusFound)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     auth.SessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.cfg.SecureCookies,
		Expires:  exp,
	})
	http.Redirect(w, r, nextPath, http.StatusFound)
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	var u AuthUser
	var pwHash string
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, workspace_id::text, name, email, role, theme, password_hash
		FROM users WHERE email = $1
	`, email).Scan(&u.ID, &u.WorkspaceID, &u.Name, &u.Email, &u.Role, &u.Theme, &pwHash)
	if err != nil || !auth.VerifyPassword(req.Password, pwHash) {
		writeJSON(w, 401, map[string]any{"error": "invalid email or password"})
		return
	}
	rawToken, err := s.createSessionAndToken(w, r, u.ID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "failed to create session"})
		return
	}
	writeJSON(w, 200, map[string]any{
		"user":        u,
		"handoff_url": s.handoffURL(rawToken, "/"),
	})
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(auth.SessionCookieName); err == nil && c.Value != "" {
		_, _ = s.pool.Exec(r.Context(), `DELETE FROM sessions WHERE token_hash = $1`, auth.HashToken(c.Value))
	}
	http.SetCookie(w, &http.Cookie{
		Name: auth.SessionCookieName, Value: "", Path: "/", HttpOnly: true, MaxAge: -1,
	})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleAuthMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var wsName string
	_ = s.pool.QueryRow(r.Context(), `SELECT name FROM workspaces WHERE id = $1`, u.WorkspaceID).Scan(&wsName)
	writeJSON(w, 200, map[string]any{"user": u, "workspace_name": wsName})
}

func (s *Server) handleForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	_ = decodeJSON(r, &req)
	email := strings.ToLower(strings.TrimSpace(req.Email))
	var userID string
	err := s.pool.QueryRow(r.Context(), `SELECT id::text FROM users WHERE email = $1`, email).Scan(&userID)
	resetToken := ""
	if err == nil {
		raw, _ := auth.RandomToken(24)
		resetToken = raw
		_, _ = s.pool.Exec(r.Context(), `
			INSERT INTO password_resets (user_id, token_hash, expires_at)
			VALUES ($1, $2, now() + interval '30 minutes')
		`, userID, auth.HashToken(raw))
	}
	// Do not leak account existence in production; include reset CLI hint for self-hosters.
	writeJSON(w, 200, map[string]any{
		"message": "If that account exists, a reset token was created. Without SMTP, run: sitelm reset-password " + email,
		"token_created": resetToken != "",
	})
}

func (s *Server) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.Password) < 8 || req.Token == "" {
		writeJSON(w, 400, map[string]any{"error": "valid token and password (8+ chars) required"})
		return
	}
	var resetID, userID string
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, user_id::text FROM password_resets
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
	`, auth.HashToken(req.Token)).Scan(&resetID, &userID)
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "reset link is invalid or expired"})
		return
	}
	pwHash, _ := auth.HashPassword(req.Password)
	_, _ = s.pool.Exec(r.Context(), `UPDATE users SET password_hash = $2 WHERE id = $1`, userID, pwHash)
	_, _ = s.pool.Exec(r.Context(), `UPDATE password_resets SET used_at = now() WHERE id = $1`, resetID)
	_, _ = s.pool.Exec(r.Context(), `DELETE FROM sessions WHERE user_id = $1`, userID)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleAcceptInvite(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token    string `json:"token"`
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil || req.Token == "" || req.Name == "" || len(req.Password) < 8 {
		writeJSON(w, 400, map[string]any{"error": "token, name, and password (8+ chars) required"})
		return
	}
	var invID, wsID, email, role string
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, workspace_id::text, email, role FROM workspace_invites
		WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()
	`, auth.HashToken(req.Token)).Scan(&invID, &wsID, &email, &role)
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "invitation is invalid or expired"})
		return
	}
	pwHash, _ := auth.HashPassword(req.Password)
	var userID string
	err = s.pool.QueryRow(r.Context(), `
		INSERT INTO users (workspace_id, name, email, password_hash, role)
		VALUES ($1, $2, $3, $4, $5) RETURNING id::text
	`, wsID, req.Name, email, pwHash, role).Scan(&userID)
	if err != nil {
		writeJSON(w, 409, map[string]any{"error": "account already exists for this email"})
		return
	}
	_, _ = s.pool.Exec(r.Context(), `UPDATE workspace_invites SET accepted_at = now() WHERE id = $1`, invID)
	_ = s.createSession(w, r, userID)
	writeJSON(w, 201, map[string]any{"user": AuthUser{ID: userID, WorkspaceID: wsID, Name: req.Name, Email: email, Role: role, Theme: "system"}})
}

func (s *Server) handleUpdateAccount(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req struct {
		Name  string `json:"name"`
		Theme string `json:"theme"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid payload"})
		return
	}
	if req.Name == "" {
		req.Name = u.Name
	}
	if req.Theme != "light" && req.Theme != "dark" && req.Theme != "system" {
		req.Theme = u.Theme
	}
	_, err := s.pool.Exec(r.Context(), `UPDATE users SET name = $2, theme = $3 WHERE id = $1`, u.ID, req.Name, req.Theme)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	u.Name = req.Name
	u.Theme = req.Theme
	writeJSON(w, 200, map[string]any{"user": u})
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.NewPassword) < 8 {
		writeJSON(w, 400, map[string]any{"error": "new password must be at least 8 characters"})
		return
	}
	var existingHash string
	_ = s.pool.QueryRow(r.Context(), `SELECT password_hash FROM users WHERE id = $1`, u.ID).Scan(&existingHash)
	if !auth.VerifyPassword(req.CurrentPassword, existingHash) {
		writeJSON(w, 401, map[string]any{"error": "current password is incorrect"})
		return
	}
	pwHash, _ := auth.HashPassword(req.NewPassword)
	_, _ = s.pool.Exec(r.Context(), `UPDATE users SET password_hash = $2 WHERE id = $1`, u.ID, pwHash)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleListSessions(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	curHash := ""
	if c, err := r.Cookie(auth.SessionCookieName); err == nil {
		curHash = auth.HashToken(c.Value)
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, user_agent, ip_address, last_seen_at, token_hash
		FROM sessions WHERE user_id = $1 AND expires_at > now()
		ORDER BY last_seen_at DESC
	`, u.ID)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	defer rows.Close()
	var list []map[string]any
	for rows.Next() {
		var id, ua, ip, th string
		var seen time.Time
		if rows.Scan(&id, &ua, &ip, &seen, &th) == nil {
			list = append(list, map[string]any{
				"id": id, "user_agent": ua, "ip_address": ip, "last_seen_at": seen, "current": th == curHash,
			})
		}
	}
	if list == nil {
		list = []map[string]any{}
	}
	writeJSON(w, 200, map[string]any{"sessions": list})
}

func (s *Server) handleRevokeSession(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	_, _ = s.pool.Exec(r.Context(), `DELETE FROM sessions WHERE id = $1 AND user_id = $2`, chi.URLParam(r, "id"), u.ID)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) handleRevokeAllSessions(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	_, _ = s.pool.Exec(r.Context(), `DELETE FROM sessions WHERE user_id = $1`, u.ID)
	http.SetCookie(w, &http.Cookie{Name: auth.SessionCookieName, Value: "", Path: "/", HttpOnly: true, MaxAge: -1})
	writeJSON(w, 200, map[string]any{"ok": true})
}
