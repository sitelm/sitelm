package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/sitelm/sitelm/internal/config"
	"github.com/sitelm/sitelm/internal/inbox"
	"github.com/sitelm/sitelm/pkg/ext"
)

func TestCapabilitiesDefaultOSS(t *testing.T) {
	srv := NewServer(nil, &config.Config{AppURL: "http://localhost:8080"}, inbox.NewHub())
	req := httptest.NewRequest(http.MethodGet, "/api/capabilities", nil)
	rec := httptest.NewRecorder()
	srv.Router(nil).ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var caps ext.Capabilities
	if err := json.Unmarshal(rec.Body.Bytes(), &caps); err != nil {
		t.Fatalf("decode failed: %v", err)
	}
	if caps.Edition != "oss" || caps.Billing || caps.PublicSignup || caps.ManagedLLM || caps.CustomDomains {
		t.Fatalf("unexpected OSS caps: %+v", caps)
	}
	if caps.OAuth == nil || len(caps.OAuth) != 0 {
		t.Fatalf("expected empty oauth list, got %#v", caps.OAuth)
	}
}

func TestCapabilitiesCloudAndMountPublic(t *testing.T) {
	srv := NewServer(nil, &config.Config{AppURL: "https://app.sitelm.ai"}, inbox.NewHub(), ext.Hooks{
		Capabilities: func(ctx context.Context, user *ext.AuthUser) ext.Capabilities {
			return ext.Capabilities{
				Edition:       "cloud",
				Billing:       true,
				PublicSignup:  true,
				OAuth:         []string{"google"},
				ManagedLLM:    true,
				CustomDomains: true,
			}
		},
		MountPublic: func(r chi.Router) {
			r.Get("/api/cloud/ping", func(w http.ResponseWriter, r *http.Request) {
				writeJSON(w, http.StatusOK, map[string]any{"pong": true})
			})
		},
	})
	router := srv.Router(nil)

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/capabilities", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var caps ext.Capabilities
	if err := json.Unmarshal(rec.Body.Bytes(), &caps); err != nil {
		t.Fatalf("decode failed: %v", err)
	}
	if caps.Edition != "cloud" || !caps.Billing || len(caps.OAuth) != 1 || caps.OAuth[0] != "google" {
		t.Fatalf("unexpected cloud caps: %+v", caps)
	}

	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/api/cloud/ping", nil))
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 from mounted route, got %d: %s", rec2.Code, rec2.Body.String())
	}
}
