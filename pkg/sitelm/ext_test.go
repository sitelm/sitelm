package sitelm_test

import (
	"context"
	"testing"

	"github.com/sitelm/sitelm/pkg/ext"
	"github.com/sitelm/sitelm/pkg/providers"
)

func TestExtHooksDefaultsAndUserContext(t *testing.T) {
	h := (ext.Hooks{}).WithDefaults()
	caps := h.Capabilities(context.Background(), nil)
	if caps.Edition != "oss" || caps.Billing || caps.PublicSignup || caps.ManagedLLM || caps.CustomDomains {
		t.Fatalf("unexpected default OSS capabilities: %+v", caps)
	}
	if caps.OAuth == nil || len(caps.OAuth) != 0 {
		t.Fatalf("expected empty non-nil OAuth slice, got %#v", caps.OAuth)
	}
	if err := h.Quota.CheckCreateBot(context.Background(), "ws-1"); err != nil {
		t.Fatalf("expected nil quota error, got %v", err)
	}
	if err := h.Quota.CheckAddSource(context.Background(), "ws-1", "bot-1"); err != nil {
		t.Fatalf("expected nil quota error, got %v", err)
	}
	if err := h.Quota.CheckChatMessage(context.Background(), "ws-1", "bot-1"); err != nil {
		t.Fatalf("expected nil quota error, got %v", err)
	}
	if err := h.Quota.CheckInviteMember(context.Background(), "ws-1"); err != nil {
		t.Fatalf("expected nil quota error, got %v", err)
	}
	h.Meter.RecordChatUsage(context.Background(), ext.UsageEvent{WorkspaceID: "ws-1"})
	if _, _, _, _, ok := h.LLM.ResolveChat(context.Background(), "ws-1", "bot-1", "gpt-4.1-mini"); ok {
		t.Fatal("expected noop LLM resolver to return ok=false")
	}

	qe := &ext.QuotaError{Code: "msg_limit", Message: "Monthly limit reached", UpgradeURL: "/billing"}
	if qe.Error() != "Monthly limit reached" {
		t.Fatalf("unexpected QuotaError string: %q", qe.Error())
	}

	u := ext.AuthUser{ID: "u-1", WorkspaceID: "ws-1", Name: "Ada", Email: "ada@example.com", Role: "owner"}
	ctx := ext.WithUser(context.Background(), u)
	got, ok := ext.UserFromContext(ctx)
	if !ok || got != u {
		t.Fatalf("user context round-trip failed: ok=%v got=%+v", ok, got)
	}
}

func TestPublicProvidersCostEstimator(t *testing.T) {
	if c := providers.EstimateCostUSD("ollama", "qwen3:8b", 10000, 2000); c != 0 {
		t.Fatalf("expected zero cost for ollama, got %f", c)
	}
	if c := providers.EstimateCostUSD("openai", "gpt-4.1-mini", 1_000_000, 0); c <= 0.39 || c >= 0.41 {
		t.Fatalf("unexpected gpt-4.1-mini cost: %f", c)
	}
}
