# Extending SiteLM (Public Core + Private Cloud)

SiteLM follows a **Public Core + Private Wrapper** architecture:

- **`sitelm` (MIT, public)** — core Go engine, React dashboard, `<11 KB` Shadow-DOM widget, Docker setup, CLI.
- **`sitelm-cloud` (proprietary, private)** — imports `github.com/sitelm/sitelm` as a Go module, mounts billing/OAuth/custom-domain routes, injects plan quotas and managed LLM credits, and ships with zero changes to core files.

No forks, no `ee/` folder inside the public MIT repo, and no merge conflicts when upgrading `sitelm`.

---

## 1. Go Backend Entry Point (`pkg/sitelm` + `pkg/ext`)

In your private `sitelm-cloud/cmd/sitelm-cloud/main.go`:

```go
package main

import (
	"context"
	"embed"
	"log"
	"net/http"
	"os/signal"
	"syscall"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/pkg/ext"
	"github.com/sitelm/sitelm/pkg/sitelm"
)

//go:embed migrations/*.sql
var cloudMigrations embed.FS

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	app, err := sitelm.New(ctx, sitelm.Options{
		Hooks: ext.Hooks{
			Capabilities: func(ctx context.Context, user *ext.AuthUser) ext.Capabilities {
				caps := ext.Capabilities{
					Edition:       "cloud",
					Billing:       true,
					PublicSignup:  true,
					OAuth:         []string{"google", "github"},
					ManagedLLM:    true,
					CustomDomains: true,
				}
				if user != nil {
					caps.Plan = &ext.PlanSummary{
						Name:         "Pro",
						Status:       "active",
						MessagesUsed: 4200,
						MessagesCap:  10000,
						UpgradeURL:   "/settings/billing",
					}
				}
				return caps
			},
			Quota: myStripeQuotaGuard{},
			Meter: myUsageMeter{},
			LLM:   myManagedLLMResolver{},
			ExtraMigrations: []ext.MigrationSource{
				{FS: cloudMigrations, Dir: "migrations", Prefix: "cloud"},
			},
			MountPublic: func(r chi.Router) {
				r.Post("/api/billing/webhook", handleStripeWebhook)
				r.Get("/api/oauth/{provider}", handleOAuthStart)
				r.Get("/api/oauth/{provider}/callback", handleOAuthCallback)
			},
			MountAuth: func(r chi.Router) {
				r.Get("/api/billing/summary", func(w http.ResponseWriter, req *http.Request) {
					user, _ := ext.UserFromContext(req.Context())
					_ = user // workspace-scoped billing query
				})
				r.Post("/api/billing/checkout", handleCreateCheckout)
			},
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	defer app.Close()

	if err := app.ListenAndServe(ctx); err != nil {
		log.Fatal(err)
	}
}
```

### Extension Interfaces (`pkg/ext`)

| Hook / Interface | OSS Default | Cloud Override |
| :--- | :--- | :--- |
| `Capabilities` | `{ edition: "oss", ...false }` | Returns `"cloud"`, OAuth providers, active `PlanSummary` |
| `QuotaGuard` | `NoopQuotaGuard` (allow all) | Return `&ext.QuotaError{Code, Message, UpgradeURL}` → HTTP `402` |
| `UsageMeter` | `NoopUsageMeter` | Receives `UsageEvent` with tokens, cost, channel, and `Managed` flag |
| `LLMResolver` | `NoopLLMResolver` (BYO only) | Fallback chat/embedding `providers.Client` when a bot has no BYO key |
| `ExtraMigrations` | none | Applied after core migrations under `<prefix>:<file>` in `schema_migrations` |
| `MountPublic` / `MountAuth` | none | Mount arbitrary chi routes; `MountAuth` receives authenticated `ext.UserFromContext(ctx)` |
| `StaticHandler` | embedded OSS dashboard | Override with a custom cloud dashboard build if desired |

### Keeping Secrets & Billing Tables Separate

Keep cloud tables (`subscriptions`, `usage_ledger`, `managed_credits`, `oauth_accounts`, `custom_domains`) inside `sitelm-cloud/migrations/` referencing core `workspaces(id)`. On startup, `app.Migrate(ctx)` runs core migrations first and cloud migrations second with zero conflicts.

---

## 2. Frontend Capabilities & Extensions (`web/`)

The React dashboard queries `GET /api/capabilities` via `<CapabilitiesProvider>`:

- **OSS build:** renders the `OSS` badge, clean email+password login, and zero billing/signup UI.
- **Cloud runtime:** automatically switches the badge to `Cloud`, renders OAuth buttons for `capabilities.oauth`, shows `"New here? Create a workspace"` when `public_signup` is true, and shows the compact sidebar plan summary when `capabilities.plan` is present.

To mount extra Cloud-only pages/nav links in a private dashboard wrapper without modifying core components, register them before rendering `<App />`:

```tsx
import { CreditCard } from 'lucide-react';
import { registerNavItem, registerRoute } from './lib/extensions';
import { BillingPage } from './cloud/BillingPage';

registerNavItem({ label: 'Billing', to: '/settings/billing', icon: CreditCard });
registerRoute({ path: '/settings/billing', element: <BillingPage />, protected: true });
```
