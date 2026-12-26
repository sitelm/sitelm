package sitelm

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sitelm/sitelm/internal/config"
	"github.com/sitelm/sitelm/internal/db"
	"github.com/sitelm/sitelm/internal/httpapi"
	"github.com/sitelm/sitelm/internal/inbox"
	"github.com/sitelm/sitelm/internal/jobs"
	"github.com/sitelm/sitelm/internal/webui"
	"github.com/sitelm/sitelm/pkg/ext"
)

// Options configures a SiteLM server instance. Zero-valued fields fall back to environment variables.
type Options struct {
	Port               string
	DatabaseURL        string
	SecretKey          string
	AppURL             string
	CrawlConcurrency   int
	EmbeddingBatchSize int
	RateLimitPerMin    int
	Hooks              ext.Hooks
}

// App bundles the database pool, background worker, HTTP router, and extension hooks.
type App struct {
	cfg    *config.Config
	pool   *pgxpool.Pool
	hub    *inbox.Hub
	worker *jobs.Worker
	server *httpapi.Server
	hooks  ext.Hooks
}

// New connects to PostgreSQL and constructs a SiteLM application ready to migrate and serve.
func New(ctx context.Context, opts Options) (*App, error) {
	cfg := config.Load()
	if opts.Port != "" {
		cfg.Port = opts.Port
	}
	if opts.DatabaseURL != "" {
		cfg.DatabaseURL = opts.DatabaseURL
	}
	if opts.AppURL != "" {
		cfg.AppURL = strings.TrimRight(opts.AppURL, "/")
		cfg.SecureCookies = strings.HasPrefix(cfg.AppURL, "https://")
	}
	if opts.SecretKey != "" {
		if decoded, err := hex.DecodeString(opts.SecretKey); err == nil && len(decoded) == 32 {
			cfg.SecretKey = decoded
		} else {
			sum := sha256.Sum256([]byte(opts.SecretKey))
			cfg.SecretKey = sum[:]
		}
	}
	if opts.CrawlConcurrency > 0 {
		cfg.CrawlConcurrency = opts.CrawlConcurrency
	}
	if opts.EmbeddingBatchSize > 0 {
		cfg.EmbeddingBatchSize = opts.EmbeddingBatchSize
	}
	if opts.RateLimitPerMin > 0 {
		cfg.RateLimitPerMin = opts.RateLimitPerMin
	}

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}

	hooks := opts.Hooks.WithDefaults()
	if hooks.StaticHandler == nil {
		hooks.StaticHandler = webui.Handler()
	}

	hub := inbox.NewHub()
	worker := jobs.NewWorker(pool, cfg.SecretKey, cfg.CrawlConcurrency, cfg.EmbeddingBatchSize)
	srv := httpapi.NewServer(pool, cfg, hub, hooks)

	return &App{
		cfg:    cfg,
		pool:   pool,
		hub:    hub,
		worker: worker,
		server: srv,
		hooks:  hooks,
	}, nil
}

// Migrate applies core SiteLM migrations followed by any registered ExtraMigrations.
func (a *App) Migrate(ctx context.Context) error {
	if err := db.Migrate(ctx, a.pool); err != nil {
		return err
	}
	for _, m := range a.hooks.ExtraMigrations {
		dir := m.Dir
		if dir == "" {
			dir = "."
		}
		if err := db.MigrateFS(ctx, a.pool, m.FS, dir, m.Prefix); err != nil {
			return err
		}
	}
	return nil
}

// Pool exposes the underlying pgxpool for extension handlers and cloud migrations.
func (a *App) Pool() *pgxpool.Pool { return a.pool }

// Handler returns the composed HTTP router including mounted extension routes and static UI.
func (a *App) Handler() http.Handler {
	return a.server.Router(a.hooks.StaticHandler)
}

// StartWorker begins processing PostgreSQL SKIP LOCKED background jobs until ctx is canceled.
func (a *App) StartWorker(ctx context.Context) {
	a.worker.Start(ctx)
}

// ListenAndServe migrates the database, starts the worker, and serves HTTP until ctx is canceled.
func (a *App) ListenAndServe(ctx context.Context) error {
	if err := a.Migrate(ctx); err != nil {
		return err
	}
	a.StartWorker(ctx)

	httpSrv := &http.Server{
		Addr:              ":" + a.cfg.Port,
		Handler:           a.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() {
		log.Printf("SiteLM v1.0 listening on http://localhost:%s", a.cfg.Port)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(shutCtx)
		return nil
	}
}

// Close releases the underlying PostgreSQL pool.
func (a *App) Close() {
	if a.pool != nil {
		a.pool.Close()
	}
}
