package ext

import (
	"context"
	"io/fs"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/pkg/providers"
)

// AuthUser represents an authenticated workspace member placed on request context.
type AuthUser struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	Role        string `json:"role"`
	Theme       string `json:"theme"`
}

type userCtxKeyType struct{}

var userCtxKey = userCtxKeyType{}

// WithUser returns a child context carrying the authenticated user.
func WithUser(ctx context.Context, u AuthUser) context.Context {
	return context.WithValue(ctx, userCtxKey, u)
}

// UserFromContext extracts the authenticated user from a request context.
func UserFromContext(ctx context.Context) (AuthUser, bool) {
	u, ok := ctx.Value(userCtxKey).(AuthUser)
	return u, ok
}

// PlanSummary describes optional hosted subscription and usage metadata.
type PlanSummary struct {
	TierID        string `json:"tier_id,omitempty"`
	Name          string `json:"name"`
	Status        string `json:"status"` // "active" | "trialing" | "past_due" | "canceled"
	MessagesUsed  int    `json:"messages_used,omitempty"`
	MessagesCap   int    `json:"messages_cap,omitempty"`
	BotsCap       int    `json:"bots_cap,omitempty"`
	PagesUsed     int    `json:"pages_used,omitempty"`
	PagesCap      int    `json:"pages_cap,omitempty"`
	WhiteLabel    bool   `json:"white_label"`
	TrialDaysLeft int    `json:"trial_days_left,omitempty"`
	UpgradeURL    string `json:"upgrade_url,omitempty"`
}

// Capabilities informs the dashboard which edition and optional features are enabled.
type Capabilities struct {
	Edition          string       `json:"edition"` // "oss" | "cloud"
	Billing          bool         `json:"billing"`
	PublicSignup     bool         `json:"public_signup"`
	OAuth            []string     `json:"oauth"`
	ManagedLLM       bool         `json:"managed_llm"`
	CustomDomains    bool         `json:"custom_domains"`
	PlatformAdmin    bool         `json:"platform_admin,omitempty"`
	StripeConfigured bool         `json:"stripe_configured,omitempty"`
	Plan             *PlanSummary `json:"plan,omitempty"`
}

// DefaultOSSCapabilities returns the default pure open-source capability set.
func DefaultOSSCapabilities() Capabilities {
	return Capabilities{
		Edition:       "oss",
		Billing:       false,
		PublicSignup:  false,
		OAuth:         []string{},
		ManagedLLM:    false,
		CustomDomains: false,
	}
}

// QuotaError signals that a workspace exceeded a plan limit (mapped to HTTP 402).
type QuotaError struct {
	Code       string `json:"code"`
	Message    string `json:"message"`
	UpgradeURL string `json:"upgrade_url,omitempty"`
}

func (e *QuotaError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	if e.Code != "" {
		return "quota exceeded: " + e.Code
	}
	return "quota exceeded"
}

// QuotaGuard enforces optional workspace limits for hosted deployments.
type QuotaGuard interface {
	CheckCreateBot(ctx context.Context, workspaceID string) error
	CheckAddSource(ctx context.Context, workspaceID, botID string) error
	CheckChatMessage(ctx context.Context, workspaceID, botID string) error
	CheckInviteMember(ctx context.Context, workspaceID string) error
}

// NoopQuotaGuard allows all actions (default for self-hosted OSS).
type NoopQuotaGuard struct{}

func (NoopQuotaGuard) CheckCreateBot(context.Context, string) error           { return nil }
func (NoopQuotaGuard) CheckAddSource(context.Context, string, string) error   { return nil }
func (NoopQuotaGuard) CheckChatMessage(context.Context, string, string) error { return nil }
func (NoopQuotaGuard) CheckInviteMember(context.Context, string) error        { return nil }

// UsageEvent describes a completed chat inference for optional billing or metering.
type UsageEvent struct {
	WorkspaceID      string
	ChatbotID        string
	Channel          string
	Provider         string
	Model            string
	PromptTokens     int
	CompletionTokens int
	CostUSD          float64
	Managed          bool
}

// UsageMeter receives chat usage events (no-op in OSS).
type UsageMeter interface {
	RecordChatUsage(ctx context.Context, ev UsageEvent)
}

// NoopUsageMeter discards usage events (default for self-hosted OSS).
type NoopUsageMeter struct{}

func (NoopUsageMeter) RecordChatUsage(context.Context, UsageEvent) {}

// LLMResolver optionally supplies managed chat/embedding clients when a bot has no BYO provider.
type LLMResolver interface {
	ResolveChat(ctx context.Context, workspaceID, botID, requestedModel string) (client providers.Client, kind, model string, managed bool, ok bool)
	ResolveEmbed(ctx context.Context, workspaceID, botID, requestedModel string) (client providers.Client, model string, ok bool)
}

// NoopLLMResolver defers exclusively to BYO workspace providers (default for OSS).
type NoopLLMResolver struct{}

func (NoopLLMResolver) ResolveChat(context.Context, string, string, string) (providers.Client, string, string, bool, bool) {
	return nil, "", "", false, false
}

func (NoopLLMResolver) ResolveEmbed(context.Context, string, string, string) (providers.Client, string, bool) {
	return nil, "", false
}

// MigrationSource registers an additional SQL migration directory (e.g., cloud billing tables).
type MigrationSource struct {
	FS     fs.FS
	Dir    string
	Prefix string
}

// Hooks defines all extension points a private hosted distribution can override.
type Hooks struct {
	Capabilities       func(ctx context.Context, user *AuthUser) Capabilities
	Quota              QuotaGuard
	Meter              UsageMeter
	LLM                LLMResolver
	MountPublic        func(r chi.Router)
	MountAuth          func(r chi.Router)
	OnWorkspaceCreated func(ctx context.Context, workspaceID, userID, requestedPlan, sourceURL string)
	OnPublicBotConfig  func(ctx context.Context, workspaceID, botID, slug, originHost string, appearance map[string]any)
	ExtraMigrations    []MigrationSource
	StaticHandler      http.Handler
}

// WithDefaults fills any nil hooks with zero-cost OSS implementations.
func (h Hooks) WithDefaults() Hooks {
	if h.Capabilities == nil {
		h.Capabilities = func(context.Context, *AuthUser) Capabilities {
			return DefaultOSSCapabilities()
		}
	}
	if h.Quota == nil {
		h.Quota = NoopQuotaGuard{}
	}
	if h.Meter == nil {
		h.Meter = NoopUsageMeter{}
	}
	if h.LLM == nil {
		h.LLM = NoopLLMResolver{}
	}
	return h
}
