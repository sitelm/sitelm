package providers

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type ChatRequest struct {
	Model       string    `json:"model"`
	Messages    []Message `json:"messages"`
	Temperature float64   `json:"temperature"`
	MaxTokens   int       `json:"max_tokens,omitempty"`
}

type Usage struct {
	PromptTokens     int `json:"prompt_tokens"`
	CompletionTokens int `json:"completion_tokens"`
}

type ChatResponse struct {
	Content string `json:"content"`
	Usage   Usage  `json:"usage"`
}

type ProviderConfig struct {
	Kind    string
	BaseURL string
	APIKey  string
}

type Client interface {
	Chat(ctx context.Context, req ChatRequest) (ChatResponse, error)
	ChatStream(ctx context.Context, req ChatRequest, onDelta func(chunk string) error) (Usage, error)
	Embed(ctx context.Context, model string, texts []string) ([][]float32, error)
	TestConnection(ctx context.Context) (latencyMs int, models []string, err error)
}

func NewClient(cfg ProviderConfig) Client {
	httpClient := &http.Client{Timeout: 120 * time.Second}
	base := strings.TrimRight(cfg.BaseURL, "/")
	switch cfg.Kind {
	case "anthropic":
		if base == "" {
			base = "https://api.anthropic.com"
		}
		return &anthropicClient{baseURL: base, apiKey: cfg.APIKey, http: httpClient}
	case "gemini":
		if base == "" {
			base = "https://generativelanguage.googleapis.com/v1beta/openai"
		}
		return &openAICompatClient{kind: "gemini", baseURL: base, apiKey: cfg.APIKey, http: httpClient}
	case "ollama":
		if base == "" {
			base = "http://localhost:11434/v1"
		}
		return &openAICompatClient{kind: "ollama", baseURL: base, apiKey: cfg.APIKey, http: httpClient}
	default:
		if base == "" {
			base = "https://api.openai.com/v1"
		}
		return &openAICompatClient{kind: cfg.Kind, baseURL: base, apiKey: cfg.APIKey, http: httpClient}
	}
}

// EstimateCostUSD returns approximate BYO token spend for common models.
func EstimateCostUSD(providerKind, model string, promptTokens, completionTokens int) float64 {
	if providerKind == "ollama" {
		return 0
	}
	m := strings.ToLower(model)
	var inPerM, outPerM float64
	switch {
	case strings.Contains(m, "gpt-4.1-mini"):
		inPerM, outPerM = 0.40, 1.60
	case strings.Contains(m, "gpt-4.1-nano"):
		inPerM, outPerM = 0.10, 0.40
	case strings.Contains(m, "gpt-4.1"):
		inPerM, outPerM = 2.00, 8.00
	case strings.Contains(m, "gpt-4o-mini"):
		inPerM, outPerM = 0.15, 0.60
	case strings.Contains(m, "claude-haiku"):
		inPerM, outPerM = 0.80, 4.00
	case strings.Contains(m, "claude-sonnet"):
		inPerM, outPerM = 3.00, 15.00
	case strings.Contains(m, "gemini-2.5-flash"):
		inPerM, outPerM = 0.15, 0.60
	default:
		inPerM, outPerM = 0.40, 1.60
	}
	return (float64(promptTokens)/1_000_000.0)*inPerM + (float64(completionTokens)/1_000_000.0)*outPerM
}

type openAICompatClient struct {
	kind    string
	baseURL string
	apiKey  string
	http    *http.Client
}

func (c *openAICompatClient) setAuth(req *http.Request) {
	req.Header.Set("Content-Type", "application/json")
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}
}

func (c *openAICompatClient) Chat(ctx context.Context, req ChatRequest) (ChatResponse, error) {
	body := map[string]any{
		"model":       req.Model,
		"messages":    req.Messages,
		"temperature": req.Temperature,
		"stream":      false,
	}
	if req.MaxTokens > 0 {
		body["max_tokens"] = req.MaxTokens
	}
	raw, _ := json.Marshal(body)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return ChatResponse{}, err
	}
	c.setAuth(httpReq)
	resp, err := c.http.Do(httpReq)
	if err != nil {
		return ChatResponse{}, err
	}
	defer resp.Body.Close()
	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return ChatResponse{}, fmt.Errorf("provider %s HTTP %d: %s", c.kind, resp.StatusCode, truncate(string(respBytes), 240))
	}
	var parsed struct {
		Choices []struct {
			Message Message `json:"message"`
		} `json:"choices"`
		Usage Usage `json:"usage"`
	}
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return ChatResponse{}, err
	}
	if len(parsed.Choices) == 0 {
		return ChatResponse{}, errors.New("empty choices from provider")
	}
	return ChatResponse{Content: parsed.Choices[0].Message.Content, Usage: parsed.Usage}, nil
}

func (c *openAICompatClient) ChatStream(ctx context.Context, req ChatRequest, onDelta func(chunk string) error) (Usage, error) {
	body := map[string]any{
		"model":       req.Model,
		"messages":    req.Messages,
		"temperature": req.Temperature,
		"stream":      true,
	}
	if c.kind != "ollama" {
		body["stream_options"] = map[string]any{"include_usage": true}
	}
	raw, _ := json.Marshal(body)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return Usage{}, err
	}
	c.setAuth(httpReq)
	resp, err := c.http.Do(httpReq)
	if err != nil {
		return Usage{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return Usage{}, fmt.Errorf("provider %s HTTP %d: %s", c.kind, resp.StatusCode, truncate(string(b), 240))
	}
	var usage Usage
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			break
		}
		var ev struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
			Usage *Usage `json:"usage"`
		}
		if err := json.Unmarshal([]byte(data), &ev); err != nil {
			continue
		}
		if ev.Usage != nil {
			usage = *ev.Usage
		}
		if len(ev.Choices) > 0 && ev.Choices[0].Delta.Content != "" {
			if err := onDelta(ev.Choices[0].Delta.Content); err != nil {
				return usage, err
			}
		}
	}
	return usage, scanner.Err()
}

func (c *openAICompatClient) Embed(ctx context.Context, model string, texts []string) ([][]float32, error) {
	if len(texts) == 0 {
		return nil, nil
	}
	body := map[string]any{
		"model": model,
		"input": texts,
	}
	raw, _ := json.Marshal(body)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/embeddings", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	c.setAuth(httpReq)
	resp, err := c.http.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return nil, fmt.Errorf("embeddings HTTP %d: %s", resp.StatusCode, truncate(string(respBytes), 240))
	}
	var parsed struct {
		Data []struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return nil, err
	}
	out := make([][]float32, len(texts))
	for i, d := range parsed.Data {
		idx := d.Index
		if idx < 0 || idx >= len(out) {
			idx = i
		}
		out[idx] = d.Embedding
	}
	return out, nil
}

func (c *openAICompatClient) TestConnection(ctx context.Context) (int, []string, error) {
	start := time.Now()
	probeURL := c.baseURL + "/models"
	if c.kind == "ollama" {
		root := strings.TrimSuffix(c.baseURL, "/v1")
		probeURL = root + "/api/tags"
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, probeURL, nil)
	if err != nil {
		return 0, nil, err
	}
	c.setAuth(httpReq)
	shortClient := &http.Client{Timeout: 8 * time.Second}
	resp, err := shortClient.Do(httpReq)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	latency := int(time.Since(start).Milliseconds())
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return latency, nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, truncate(string(b), 160))
	}
	var models []string
	if c.kind == "ollama" {
		var tags struct {
			Models []struct {
				Name string `json:"name"`
			} `json:"models"`
		}
		if json.Unmarshal(b, &tags) == nil {
			for _, m := range tags.Models {
				models = append(models, m.Name)
			}
		}
	} else {
		var list struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if json.Unmarshal(b, &list) == nil {
			for i, m := range list.Data {
				if i >= 20 {
					break
				}
				models = append(models, m.ID)
			}
		}
	}
	return latency, models, nil
}

type anthropicClient struct {
	baseURL string
	apiKey  string
	http    *http.Client
}

func (c *anthropicClient) splitMessages(msgs []Message) (string, []map[string]string) {
	var sys []string
	var out []map[string]string
	for _, m := range msgs {
		if m.Role == "system" {
			sys = append(sys, m.Content)
		} else {
			role := m.Role
			if role != "assistant" {
				role = "user"
			}
			out = append(out, map[string]string{"role": role, "content": m.Content})
		}
	}
	return strings.Join(sys, "\n\n"), out
}

func (c *anthropicClient) Chat(ctx context.Context, req ChatRequest) (ChatResponse, error) {
	sys, msgs := c.splitMessages(req.Messages)
	maxTok := req.MaxTokens
	if maxTok == 0 {
		maxTok = 1024
	}
	payload := map[string]any{
		"model":       req.Model,
		"max_tokens":  maxTok,
		"temperature": req.Temperature,
		"messages":    msgs,
	}
	if sys != "" {
		payload["system"] = sys
	}
	raw, _ := json.Marshal(payload)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return ChatResponse{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", c.apiKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")
	resp, err := c.http.Do(httpReq)
	if err != nil {
		return ChatResponse{}, err
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return ChatResponse{}, fmt.Errorf("anthropic HTTP %d: %s", resp.StatusCode, truncate(string(b), 240))
	}
	var parsed struct {
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
		Usage struct {
			InputTokens  int `json:"input_tokens"`
			OutputTokens int `json:"output_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(b, &parsed); err != nil {
		return ChatResponse{}, err
	}
	var sb strings.Builder
	for _, p := range parsed.Content {
		sb.WriteString(p.Text)
	}
	return ChatResponse{
		Content: sb.String(),
		Usage:   Usage{PromptTokens: parsed.Usage.InputTokens, CompletionTokens: parsed.Usage.OutputTokens},
	}, nil
}

func (c *anthropicClient) ChatStream(ctx context.Context, req ChatRequest, onDelta func(chunk string) error) (Usage, error) {
	sys, msgs := c.splitMessages(req.Messages)
	payload := map[string]any{
		"model":       req.Model,
		"max_tokens":  1024,
		"temperature": req.Temperature,
		"messages":    msgs,
		"stream":      true,
	}
	if sys != "" {
		payload["system"] = sys
	}
	raw, _ := json.Marshal(payload)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/v1/messages", bytes.NewReader(raw))
	if err != nil {
		return Usage{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", c.apiKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")
	resp, err := c.http.Do(httpReq)
	if err != nil {
		return Usage{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return Usage{}, fmt.Errorf("anthropic HTTP %d: %s", resp.StatusCode, truncate(string(b), 240))
	}
	var usage Usage
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		var ev struct {
			Type  string `json:"type"`
			Delta struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"delta"`
			Message struct {
				Usage struct {
					InputTokens int `json:"input_tokens"`
				} `json:"usage"`
			} `json:"message"`
			Usage struct {
				OutputTokens int `json:"output_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal([]byte(strings.TrimSpace(strings.TrimPrefix(line, "data:"))), &ev) != nil {
			continue
		}
		switch ev.Type {
		case "message_start":
			usage.PromptTokens = ev.Message.Usage.InputTokens
		case "message_delta":
			usage.CompletionTokens = ev.Usage.OutputTokens
		case "content_block_delta":
			if ev.Delta.Text != "" {
				if err := onDelta(ev.Delta.Text); err != nil {
					return usage, err
				}
			}
		}
	}
	return usage, scanner.Err()
}

func (c *anthropicClient) Embed(_ context.Context, _ string, _ []string) ([][]float32, error) {
	return nil, errors.New("anthropic does not provide a native embeddings endpoint; select OpenAI, Gemini, or Ollama for embeddings")
}

func (c *anthropicClient) TestConnection(ctx context.Context) (int, []string, error) {
	start := time.Now()
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/v1/models", nil)
	if err != nil {
		return 0, nil, err
	}
	httpReq.Header.Set("x-api-key", c.apiKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")
	resp, err := (&http.Client{Timeout: 8 * time.Second}).Do(httpReq)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	lat := int(time.Since(start).Milliseconds())
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(resp.Body)
		return lat, nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, truncate(string(b), 160))
	}
	return lat, []string{"claude-sonnet-4-20250514", "claude-3-5-haiku-latest"}, nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}
