package sitelm_test

import (
	"testing"

	"github.com/sitelm/sitelm/internal/auth"
	"github.com/sitelm/sitelm/internal/crawler"
	"github.com/sitelm/sitelm/internal/ingest"
	"github.com/sitelm/sitelm/pkg/providers"
)

func TestPasswordAndEncryption(t *testing.T) {
	h, err := auth.HashPassword("super-secure-123")
	if err != nil {
		t.Fatalf("hash failed: %v", err)
	}
	if !auth.VerifyPassword("super-secure-123", h) {
		t.Fatal("expected password to verify")
	}
	if auth.VerifyPassword("wrong-password", h) {
		t.Fatal("expected wrong password to fail")
	}

	key := make([]byte, 32)
	enc, err := auth.Encrypt(key, "sk-test-secret-123")
	if err != nil {
		t.Fatalf("encrypt failed: %v", err)
	}
	dec, err := auth.Decrypt(key, enc)
	if err != nil || dec != "sk-test-secret-123" {
		t.Fatalf("decrypt mismatch: %q (%v)", dec, err)
	}
}

func TestAPIKeyGeneration(t *testing.T) {
	plain, prefix, hash, err := auth.GenerateAPIKey()
	if err != nil {
		t.Fatal(err)
	}
	if len(plain) < 40 || prefix == "" || len(hash) != 64 {
		t.Fatalf("unexpected api key fields: len=%d prefix=%s hash=%d", len(plain), prefix, len(hash))
	}
	if auth.HashToken(plain) != hash {
		t.Fatal("hash mismatch")
	}
}

func TestCrawlerHTMLAndExclusions(t *testing.T) {
	title, md, links := crawler.HTMLToMarkdownAndLinks(`
		<html><head><title>Custom Domains</title></head>
		<body><nav>Ignored Nav</nav><h1>TLS Setup</h1><p>Add a CNAME record.</p><a href="/docs/tls">TLS</a><script>alert(1)</script></body></html>
	`)
	if title != "Custom Domains" {
		t.Fatalf("got title %q", title)
	}
	if len(links) != 1 || links[0] != "/docs/tls" {
		t.Fatalf("unexpected links: %v", links)
	}
	if md == "" || contains(md, "Ignored Nav") || contains(md, "alert(1)") {
		t.Fatalf("unexpected markdown: %q", md)
	}
	if !crawler.IsExcluded("https://docs.sitelm.com/changelog/2026", []string{"/changelog/*"}) {
		t.Fatal("expected /changelog/* exclusion to match")
	}
	if crawler.IsExcluded("https://docs.sitelm.com/api/keys", []string{"/changelog/*"}) {
		t.Fatal("expected /api/keys not to be excluded")
	}
}

func TestSemanticChunker(t *testing.T) {
	input := "Paragraph one.\n\nParagraph two with more content.\n\nParagraph three finishes the section."
	chunks := ingest.SplitMarkdown(input, 50, 10)
	if len(chunks) < 2 {
		t.Fatalf("expected multiple chunks, got %d", len(chunks))
	}
	if chunks[0].TokenCount <= 0 {
		t.Fatal("expected positive token count")
	}
}

func TestCostEstimator(t *testing.T) {
	if c := providers.EstimateCostUSD("ollama", "qwen3:8b", 10000, 2000); c != 0 {
		t.Fatalf("ollama cost must be 0, got %f", c)
	}
	if c := providers.EstimateCostUSD("openai", "gpt-4.1-mini", 1_000_000, 0); c <= 0.39 || c >= 0.41 {
		t.Fatalf("unexpected gpt-4.1-mini cost: %f", c)
	}
}

func contains(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(s) > 0 && findSub(s, sub))
}
func findSub(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
