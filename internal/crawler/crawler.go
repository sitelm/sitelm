package crawler

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/html"
)

type CrawledPage struct {
	URL         string
	Title       string
	Markdown    string
	ContentHash string
	ETag        string
	HTTPStatus  int
	Blocked     bool
	Error       string
}

type Options struct {
	MaxPages        int
	Concurrency     int
	ExcludePatterns []string
	Kind            string // website, sitemap, llms_txt
}

type Crawler struct {
	http *http.Client
}

func New() *Crawler {
	return &Crawler{
		http: &http.Client{
			Timeout: 20 * time.Second,
		},
	}
}

func HashContent(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func IsExcluded(rawURL string, patterns []string) bool {
	u, err := url.Parse(rawURL)
	if err != nil {
		return false
	}
	p := u.Path
	for _, pat := range patterns {
		pat = strings.TrimSpace(pat)
		if pat == "" {
			continue
		}
		if strings.HasSuffix(pat, "*") {
			prefix := strings.TrimSuffix(pat, "*")
			if strings.HasPrefix(p, prefix) {
				return true
			}
		} else if ok, _ := path.Match(pat, p); ok {
			return true
		} else if p == pat {
			return true
		}
	}
	return false
}

func (c *Crawler) Crawl(ctx context.Context, startURL string, opts Options) ([]CrawledPage, error) {
	if opts.MaxPages <= 0 {
		opts.MaxPages = 100
	}
	if opts.Concurrency <= 0 {
		opts.Concurrency = 4
	}
	parsedStart, err := url.Parse(strings.TrimSpace(startURL))
	if err != nil || parsedStart.Scheme == "" || parsedStart.Host == "" {
		return nil, fmt.Errorf("invalid URL: %s", startURL)
	}
	origin := parsedStart.Scheme + "://" + parsedStart.Host

	if opts.Kind == "llms_txt" {
		p := c.fetchMarkdown(ctx, startURL)
		return []CrawledPage{p}, nil
	}

	seen := map[string]bool{}
	var queue []string
	enqueue := func(raw string) {
		n := normalizeURL(raw, parsedStart)
		if n == "" || seen[n] {
			return
		}
		if !strings.HasPrefix(n, origin) {
			return
		}
		if len(seen) >= opts.MaxPages {
			return
		}
		seen[n] = true
		queue = append(queue, n)
	}

	if opts.Kind == "sitemap" || strings.HasSuffix(strings.ToLower(parsedStart.Path), ".xml") {
		for _, u := range c.fetchSitemap(ctx, startURL) {
			enqueue(u)
		}
	} else {
		enqueue(startURL)
		// Best-effort sitemap discovery
		for _, u := range c.fetchSitemap(ctx, origin+"/sitemap.xml") {
			enqueue(u)
		}
	}

	var mu sync.Mutex
	var results []CrawledPage
	idx := 0
	var wg sync.WaitGroup

	worker := func() {
		defer wg.Done()
		for {
			if ctx.Err() != nil {
				return
			}
			mu.Lock()
			if idx >= len(queue) {
				mu.Unlock()
				return
			}
			target := queue[idx]
			idx++
			mu.Unlock()

			if IsExcluded(target, opts.ExcludePatterns) {
				mu.Lock()
				results = append(results, CrawledPage{URL: target, Title: target, HTTPStatus: 200, Blocked: false})
				mu.Unlock()
				continue
			}

			page, links := c.fetchHTMLPage(ctx, target)
			mu.Lock()
			results = append(results, page)
			if opts.Kind != "sitemap" {
				for _, l := range links {
					enqueue(l)
				}
			}
			mu.Unlock()
		}
	}

	for i := 0; i < opts.Concurrency; i++ {
		wg.Add(1)
		go worker()
	}
	wg.Wait()
	return results, nil
}

func (c *Crawler) fetchSitemap(ctx context.Context, sitemapURL string) []string {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sitemapURL, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("User-Agent", "SiteLM-Crawler/1.0 (+https://github.com/sitelm/sitelm)")
	resp, err := c.http.Do(req)
	if err != nil || resp.StatusCode >= 300 {
		if resp != nil {
			resp.Body.Close()
		}
		return nil
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil {
		return nil
	}
	var urlSet struct {
		URLs []struct {
			Loc string `xml:"loc"`
		} `xml:"url"`
	}
	if xml.Unmarshal(body, &urlSet) == nil && len(urlSet.URLs) > 0 {
		var out []string
		for _, u := range urlSet.URLs {
			if u.Loc != "" {
				out = append(out, strings.TrimSpace(u.Loc))
			}
		}
		return out
	}
	return nil
}

func (c *Crawler) fetchMarkdown(ctx context.Context, target string) CrawledPage {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return CrawledPage{URL: target, Error: err.Error()}
	}
	req.Header.Set("User-Agent", "SiteLM-Crawler/1.0")
	resp, err := c.http.Do(req)
	if err != nil {
		return CrawledPage{URL: target, Error: err.Error(), Blocked: true}
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	md := strings.TrimSpace(string(b))
	return CrawledPage{
		URL:         target,
		Title:       path.Base(target),
		Markdown:    md,
		ContentHash: HashContent(md),
		ETag:        resp.Header.Get("ETag"),
		HTTPStatus:  resp.StatusCode,
		Blocked:     resp.StatusCode >= 400,
	}
}

func (c *Crawler) fetchHTMLPage(ctx context.Context, target string) (CrawledPage, []string) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return CrawledPage{URL: target, Error: err.Error(), Blocked: true}, nil
	}
	req.Header.Set("User-Agent", "SiteLM-Crawler/1.0 (+https://github.com/sitelm/sitelm)")
	req.Header.Set("Accept", "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5")
	resp, err := c.http.Do(req)
	if err != nil {
		return CrawledPage{URL: target, Error: err.Error(), Blocked: true}, nil
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return CrawledPage{
			URL:        target,
			Title:      target,
			HTTPStatus: resp.StatusCode,
			Blocked:    true,
			Error:      fmt.Sprintf("HTTP %d", resp.StatusCode),
		}, nil
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/plain") || strings.Contains(ct, "text/markdown") {
		md := strings.TrimSpace(string(b))
		return CrawledPage{
			URL:         target,
			Title:       path.Base(target),
			Markdown:    md,
			ContentHash: HashContent(md),
			ETag:        resp.Header.Get("ETag"),
			HTTPStatus:  resp.StatusCode,
		}, nil
	}
	title, md, links := HTMLToMarkdownAndLinks(string(b))
	if title == "" {
		title = target
	}
	return CrawledPage{
		URL:         target,
		Title:       title,
		Markdown:    md,
		ContentHash: HashContent(md),
		ETag:        resp.Header.Get("ETag"),
		HTTPStatus:  resp.StatusCode,
	}, links
}

var multiSpaceRe = regexp.MustCompile(`[ \t]{2,}`)
var multiNLRe = regexp.MustCompile(`\n{3,}`)

func HTMLToMarkdownAndLinks(rawHTML string) (title string, markdown string, links []string) {
	doc, err := html.Parse(strings.NewReader(rawHTML))
	if err != nil {
		return "", rawHTML, nil
	}
	var sb strings.Builder
	var walk func(*html.Node, bool)
	skipTags := map[string]bool{
		"script": true, "style": true, "noscript": true, "svg": true,
		"nav": true, "footer": true, "aside": true, "iframe": true,
	}
	walk = func(n *html.Node, inTitle bool) {
		if n.Type == html.DocumentNode {
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c, inTitle)
			}
			return
		}
		if n.Type == html.ElementNode {
			tag := strings.ToLower(n.Data)
			if skipTags[tag] {
				return
			}
			if tag == "a" {
				for _, a := range n.Attr {
					if a.Key == "href" && a.Val != "" {
						links = append(links, a.Val)
					}
				}
			}
			switch tag {
			case "title":
				for c := n.FirstChild; c != nil; c = c.NextSibling {
					walk(c, true)
				}
				return
			case "h1":
				sb.WriteString("\n\n# ")
			case "h2":
				sb.WriteString("\n\n## ")
			case "h3":
				sb.WriteString("\n\n### ")
			case "p", "div", "section", "article", "br", "tr":
				sb.WriteString("\n")
			case "li":
				sb.WriteString("\n- ")
			case "pre":
				sb.WriteString("\n\n```\n")
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c, inTitle)
			}
			switch tag {
			case "h1", "h2", "h3", "p":
				sb.WriteString("\n")
			case "pre":
				sb.WriteString("\n```\n\n")
			}
			return
		}
		if n.Type == html.TextNode {
			t := strings.ReplaceAll(n.Data, "\r", "")
			if inTitle {
				if title == "" {
					title = strings.TrimSpace(t)
				}
				return
			}
			t = multiSpaceRe.ReplaceAllString(t, " ")
			sb.WriteString(t)
		}
	}
	walk(doc, false)
	md := strings.TrimSpace(multiNLRe.ReplaceAllString(sb.String(), "\n\n"))
	return title, md, links
}

func normalizeURL(raw string, base *url.URL) string {
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.HasPrefix(raw, "#") || strings.HasPrefix(raw, "mailto:") || strings.HasPrefix(raw, "tel:") || strings.HasPrefix(raw, "javascript:") {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	resolved := base.ResolveReference(u)
	resolved.Fragment = ""
	resolved.RawQuery = ""
	ext := strings.ToLower(path.Ext(resolved.Path))
	switch ext {
	case ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js", ".ico", ".woff", ".woff2", ".zip", ".mp4":
		return ""
	}
	return strings.TrimRight(resolved.String(), "/")
}
