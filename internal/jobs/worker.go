package jobs

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/crawler"
	"github.com/sitelm/sitelm/internal/ingest"
	"github.com/sitelm/sitelm/pkg/providers"
)

type Worker struct {
	pool      *pgxpool.Pool
	secretKey []byte
	crawler   *crawler.Crawler
	batchSize int
	conc      int
}

func NewWorker(pool *pgxpool.Pool, secretKey []byte, concurrency, batchSize int) *Worker {
	return &Worker{
		pool:      pool,
		secretKey: secretKey,
		crawler:   crawler.New(),
		batchSize: batchSize,
		conc:      concurrency,
	}
}

func Enqueue(ctx context.Context, pool *pgxpool.Pool, kind, target string, payload any) error {
	b, _ := json.Marshal(payload)
	_, err := pool.Exec(ctx, `
		INSERT INTO jobs (kind, target, payload, status, run_at)
		VALUES ($1, $2, $3, 'queued', now())
	`, kind, target, b)
	return err
}

func (w *Worker) Start(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				w.processOne(ctx)
			}
		}
	}()
	// Lightweight daily/weekly auto-sync scheduler
	go func() {
		ticker := time.NewTicker(15 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				w.enqueueDueSyncs(ctx)
			}
		}
	}()
}

func (w *Worker) enqueueDueSyncs(ctx context.Context) {
	rows, err := w.pool.Query(ctx, `
		SELECT id::text, title FROM sources
		WHERE kind IN ('website', 'sitemap', 'llms_txt')
		  AND status <> 'syncing'
		  AND (
		      (sync_schedule = 'daily' AND (last_synced_at IS NULL OR last_synced_at < now() - interval '24 hours'))
		      OR (sync_schedule = 'weekly' AND (last_synced_at IS NULL OR last_synced_at < now() - interval '7 days'))
		  )
	`)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id, title string
		if rows.Scan(&id, &title) == nil {
			_ = Enqueue(ctx, w.pool, "crawl.source", title, map[string]string{"source_id": id})
		}
	}
}

func (w *Worker) processOne(ctx context.Context) {
	tx, err := w.pool.Begin(ctx)
	if err != nil {
		return
	}
	var id, kind string
	var payloadRaw []byte
	var attempts int
	err = tx.QueryRow(ctx, `
		SELECT id::text, kind, payload, attempts
		FROM jobs
		WHERE status = 'queued' AND run_at <= now()
		ORDER BY run_at ASC
		LIMIT 1
		FOR UPDATE SKIP LOCKED
	`).Scan(&id, &kind, &payloadRaw, &attempts)
	if err != nil {
		_ = tx.Rollback(ctx)
		return
	}
	_, _ = tx.Exec(ctx, `UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = now() WHERE id = $1`, id)
	if err := tx.Commit(ctx); err != nil {
		return
	}

	var runErr error
	switch kind {
	case "crawl.source":
		runErr = w.runCrawlSource(ctx, payloadRaw)
	case "webhook.deliver":
		runErr = w.runWebhookDelivery(ctx, payloadRaw, attempts+1)
	case "reindex.bot":
		runErr = w.runReindexBot(ctx, payloadRaw)
	default:
		runErr = fmt.Errorf("unknown job kind: %s", kind)
	}

	if runErr != nil {
		log.Printf("job %s (%s) failed: %v", id, kind, runErr)
		if attempts+1 >= 3 {
			_, _ = w.pool.Exec(ctx, `UPDATE jobs SET status = 'failed', last_error = $2 WHERE id = $1`, id, runErr.Error())
		} else {
			_, _ = w.pool.Exec(ctx, `UPDATE jobs SET status = 'queued', last_error = $2, run_at = now() + interval '15 seconds' WHERE id = $1`, id, runErr.Error())
		}
		return
	}
	_, _ = w.pool.Exec(ctx, `UPDATE jobs SET status = 'completed', completed_at = now(), last_error = '' WHERE id = $1`, id)
}

func (w *Worker) getEmbedClient(ctx context.Context, chatbotID string) (providers.Client, string) {
	var kind, baseURL, keyEnc, model string
	err := w.pool.QueryRow(ctx, `
		SELECT p.kind, p.base_url, p.api_key_enc, b.embedding_model
		FROM chatbots b
		JOIN ai_providers p ON p.id = b.embedding_provider_id
		WHERE b.id = $1
	`, chatbotID).Scan(&kind, &baseURL, &keyEnc, &model)
	if err != nil {
		return nil, ""
	}
	apiKey, _ := auth.Decrypt(w.secretKey, keyEnc)
	if kind != "ollama" && apiKey == "" {
		return nil, ""
	}
	return providers.NewClient(providers.ProviderConfig{Kind: kind, BaseURL: baseURL, APIKey: apiKey}), model
}

func (w *Worker) runCrawlSource(ctx context.Context, raw []byte) error {
	var p struct {
		SourceID string `json:"source_id"`
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return err
	}
	var chatbotID, kind, uri string
	var excludesRaw []byte
	err := w.pool.QueryRow(ctx, `
		SELECT chatbot_id::text, kind, uri, exclude_patterns FROM sources WHERE id = $1
	`, p.SourceID).Scan(&chatbotID, &kind, &uri, &excludesRaw)
	if err != nil {
		return err
	}
	var excludes []string
	_ = json.Unmarshal(excludesRaw, &excludes)

	_, _ = w.pool.Exec(ctx, `UPDATE sources SET status = 'syncing', last_error = '' WHERE id = $1`, p.SourceID)

	pages, err := w.crawler.Crawl(ctx, uri, crawler.Options{
		MaxPages:        100,
		Concurrency:     w.conc,
		ExcludePatterns: excludes,
		Kind:            kind,
	})
	if err != nil {
		_, _ = w.pool.Exec(ctx, `UPDATE sources SET status = 'failed', last_error = $2 WHERE id = $1`, p.SourceID, err.Error())
		return err
	}

	embedClient, embedModel := w.getEmbedClient(ctx, chatbotID)
	added, modified, skipped, blocked := 0, 0, 0, 0
	totalChunks := 0

	for _, pg := range pages {
		diffState := "new"
		if crawler.IsExcluded(pg.URL, excludes) {
			diffState = "excluded"
			_, _ = w.pool.Exec(ctx, `
				INSERT INTO source_pages (source_id, chatbot_id, url, title, http_status, diff_state, included, chunk_count)
				VALUES ($1, $2, $3, $4, 200, 'excluded', false, 0)
				ON CONFLICT (source_id, url) DO UPDATE SET diff_state = 'excluded', included = false, updated_at = now()
			`, p.SourceID, chatbotID, pg.URL, pg.Title)
			continue
		}
		if pg.Blocked {
			blocked++
			_, _ = w.pool.Exec(ctx, `
				INSERT INTO source_pages (source_id, chatbot_id, url, title, http_status, diff_state, included, chunk_count, last_error)
				VALUES ($1, $2, $3, $4, $5, 'blocked', false, 0, $6)
				ON CONFLICT (source_id, url) DO UPDATE SET http_status = $5, diff_state = 'blocked', included = false, last_error = $6, updated_at = now()
			`, p.SourceID, chatbotID, pg.URL, pg.Title, pg.HTTPStatus, pg.Error)
			continue
		}
		var existingID, existingHash string
		var existingChunks int
		err := w.pool.QueryRow(ctx, `
			SELECT id::text, content_hash, chunk_count FROM source_pages WHERE source_id = $1 AND url = $2
		`, p.SourceID, pg.URL).Scan(&existingID, &existingHash, &existingChunks)
		if err == nil && existingHash == pg.ContentHash && pg.ContentHash != "" {
			skipped++
			totalChunks += existingChunks
			_, _ = w.pool.Exec(ctx, `UPDATE source_pages SET diff_state = 'unchanged', updated_at = now() WHERE id = $1`, existingID)
			continue
		}
		if err == nil {
			diffState = "modified"
			modified++
		} else {
			added++
		}
		var pageID string
		err = w.pool.QueryRow(ctx, `
			INSERT INTO source_pages (source_id, chatbot_id, url, title, markdown, content_hash, etag, http_status, diff_state, included, last_error)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, '')
			ON CONFLICT (source_id, url) DO UPDATE SET
				title = EXCLUDED.title,
				markdown = EXCLUDED.markdown,
				content_hash = EXCLUDED.content_hash,
				etag = EXCLUDED.etag,
				http_status = EXCLUDED.http_status,
				diff_state = EXCLUDED.diff_state,
				last_error = '',
				updated_at = now()
			RETURNING id::text
		`, p.SourceID, chatbotID, pg.URL, pg.Title, pg.Markdown, pg.ContentHash, pg.ETag, pg.HTTPStatus, diffState).Scan(&pageID)
		if err != nil {
			continue
		}
		n, _, _ := ingest.ReplacePageChunks(ctx, w.pool, chatbotID, p.SourceID, pageID, pg.Title, pg.URL, pg.Markdown, embedClient, embedModel, w.batchSize)
		totalChunks += n
	}

	status := "indexed"
	if blocked > 0 && added+modified+skipped > 0 {
		status = "partial"
	} else if blocked > 0 && added+modified+skipped == 0 {
		status = "failed"
	}
	_, _ = w.pool.Exec(ctx, `
		UPDATE sources SET
			status = $2, page_count = $3, chunk_count = $4,
			added_count = $5, modified_count = $6, skipped_count = $7,
			last_synced_at = now()
		WHERE id = $1
	`, p.SourceID, status, len(pages), totalChunks, added, modified, skipped)

	// Enqueue webhook if configured
	_ = w.emitWebhookEvent(ctx, chatbotID, "source.sync_completed", map[string]any{
		"source_id": p.SourceID, "status": status, "pages": len(pages), "chunks": totalChunks,
	})
	return nil
}

func (w *Worker) runReindexBot(ctx context.Context, raw []byte) error {
	var p struct {
		ChatbotID string `json:"chatbot_id"`
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return err
	}
	_, _ = w.pool.Exec(ctx, `UPDATE chatbots SET reindex_status = 'running', reindex_progress = 0 WHERE id = $1`, p.ChatbotID)
	rows, err := w.pool.Query(ctx, `
		SELECT id::text, source_id::text, title, url, markdown
		FROM source_pages WHERE chatbot_id = $1 AND included = true
	`, p.ChatbotID)
	if err != nil {
		return err
	}
	type item struct{ id, src, title, url, md string }
	var items []item
	for rows.Next() {
		var it item
		if rows.Scan(&it.id, &it.src, &it.title, &it.url, &it.md) == nil {
			items = append(items, it)
		}
	}
	rows.Close()

	embedClient, embedModel := w.getEmbedClient(ctx, p.ChatbotID)
	for i, it := range items {
		_, _, _ = ingest.ReplacePageChunks(ctx, w.pool, p.ChatbotID, it.src, it.id, it.title, it.url, it.md, embedClient, embedModel, w.batchSize)
		pct := int(float64(i+1) / float64(len(items)) * 100)
		_, _ = w.pool.Exec(ctx, `UPDATE chatbots SET reindex_progress = $2 WHERE id = $1`, p.ChatbotID, pct)
	}
	_, _ = w.pool.Exec(ctx, `UPDATE chatbots SET reindex_status = 'idle', reindex_progress = 100 WHERE id = $1`, p.ChatbotID)
	return nil
}

func (w *Worker) emitWebhookEvent(ctx context.Context, chatbotID, event string, data map[string]any) error {
	rows, err := w.pool.Query(ctx, `
		SELECT id::text, url, secret_enc, events FROM webhooks WHERE chatbot_id = $1 AND enabled = true
	`, chatbotID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var whID, whURL, secretEnc string
		var evRaw []byte
		if rows.Scan(&whID, &whURL, &secretEnc, &evRaw) == nil {
			var evs []string
			_ = json.Unmarshal(evRaw, &evs)
			matched := len(evs) == 0
			for _, e := range evs {
				if e == event || e == "*" {
					matched = true
					break
				}
			}
			if matched {
				_ = Enqueue(ctx, w.pool, "webhook.deliver", event+" to "+whURL, map[string]any{
					"webhook_id": whID,
					"chatbot_id": chatbotID,
					"event":      event,
					"url":        whURL,
					"secret_enc": secretEnc,
					"data":       data,
				})
			}
		}
	}
	return nil
}

func (w *Worker) runWebhookDelivery(ctx context.Context, raw []byte, attempt int) error {
	var p struct {
		WebhookID string         `json:"webhook_id"`
		ChatbotID string         `json:"chatbot_id"`
		Event     string         `json:"event"`
		URL       string         `json:"url"`
		SecretEnc string         `json:"secret_enc"`
		Data      map[string]any `json:"data"`
	}
	if err := json.Unmarshal(raw, &p); err != nil {
		return err
	}
	secret, _ := auth.Decrypt(w.secretKey, p.SecretEnc)
	body, _ := json.Marshal(map[string]any{
		"event":     p.Event,
		"timestamp": time.Now().UTC().Format(time.RFC3339),
		"data":      p.Data,
	})
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.URL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-SiteLM-Event", p.Event)
	req.Header.Set("X-SiteLM-Signature", sig)

	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	dur := int(time.Since(start).Milliseconds())
	status := 0
	excerpt := ""
	if err != nil {
		excerpt = err.Error()
	} else {
		defer resp.Body.Close()
		status = resp.StatusCode
		rb, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		excerpt = strings.TrimSpace(string(rb))
	}
	_, _ = w.pool.Exec(ctx, `
		INSERT INTO webhook_deliveries (webhook_id, chatbot_id, event, endpoint_url, payload, http_status, duration_ms, attempt, response_excerpt)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, nilIfEmpty(p.WebhookID), p.ChatbotID, p.Event, p.URL, body, status, dur, attempt, excerpt)
	if err != nil {
		return err
	}
	if status >= 400 {
		return fmt.Errorf("webhook HTTP %d", status)
	}
	return nil
}

func nilIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}
