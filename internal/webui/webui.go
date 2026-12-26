package webui

import (
	"embed"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist
var distFS embed.FS

//go:embed all:widget
var widgetFS embed.FS

const embedDemoHTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SiteLM Cloud Docs — Live Embed Demo</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; background: #F8FAFC; color: #0F172A; line-height: 1.55; }
    header { background: #FFFFFF; border-bottom: 1px solid #E2E8F0; padding: 14px 40px; display: flex; align-items: center; justify-content: space-between; }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 16px; }
    .logo { width: 28px; height: 28px; border-radius: 7px; background: #1D4ED8; color: #fff; display: grid; place-items: center; font-weight: 700; }
    nav a { margin-left: 20px; text-decoration: none; color: #475569; font-size: 14px; font-weight: 500; }
    main { max-width: 1200px; margin: 36px auto; padding: 0 24px; display: grid; grid-template-columns: 200px minmax(0, 680px); gap: 36px; }
    aside { font-size: 14px; color: #475569; }
    aside h4 { margin: 0 0 10px; font-size: 12px; color: #0F172A; font-weight: 600; }
    aside div { padding: 6px 0; }
    aside .active { color: #1D4ED8; font-weight: 600; }
    h1 { margin: 0 0 8px; font-size: 28px; letter-spacing: -0.02em; }
    p.lead { margin: 0 0 24px; color: #475569; font-size: 15px; }
    .inline-wrap { height: 480px; }
    @media (max-width: 768px) { main { grid-template-columns: 1fr; } aside { display: none; } }
  </style>
</head>
<body>
  <header>
    <div class="brand"><div class="logo">S</div>SiteLM Cloud Docs</div>
    <nav><a href="#">Guides</a><a href="#">API Reference</a><a href="#">Status</a></nav>
  </header>
  <main>
    <aside>
      <h4>Documentation</h4>
      <div>Getting started</div>
      <div class="active">Custom domains &amp; TLS</div>
      <div>API rate limits</div>
      <div>Webhooks &amp; HMAC</div>
      <div>Self-hosting guide</div>
    </aside>
    <section>
      <h1>Ask SiteLM Docs</h1>
      <p class="lead">This page runs both the inline assistant and the floating chat widget via a single <code>&lt;script src="/widget.js"&gt;</code> tag.</p>
      <div class="inline-wrap" data-sitelm-inline="sitelm-docs"></div>
    </section>
  </main>
  <script defer src="/widget.js" data-bot="sitelm-docs" data-theme="light"></script>
</body>
</html>`

func Handler() http.Handler {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return http.NotFoundHandler()
	}
	wSub, _ := fs.Sub(widgetFS, "widget")
	fileServer := http.FileServer(http.FS(sub))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := path.Clean(r.URL.Path)

		if p == "/widget.js" {
			data, err := fs.ReadFile(wSub, "widget.js")
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			w.Header().Set("Access-Control-Allow-Origin", "*")
			w.Header().Set("Cache-Control", "public, max-age=300")
			_, _ = w.Write(data)
			return
		}

		if p == "/embed-demo" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(embedDemoHTML))
			return
		}

		// Try serving static file from dist/
		trimmed := strings.TrimPrefix(p, "/")
		if trimmed != "" {
			if info, err := fs.Stat(sub, trimmed); err == nil && !info.IsDir() {
				fileServer.ServeHTTP(w, r)
				return
			}
		}

		// SPA fallback to index.html
		indexBytes, err := fs.ReadFile(sub, "index.html")
		if err != nil {
			w.Header().Set("Content-Type", "text/plain")
			_, _ = w.Write([]byte("SiteLM server running. Build web/dist to serve the dashboard."))
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(indexBytes)
	})
}
