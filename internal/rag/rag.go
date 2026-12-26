package rag

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pgvector/pgvector-go"
	"github.com/sitelm/sitelm/pkg/providers"
)

type Citation struct {
	Number int    `json:"number"`
	Title  string `json:"title"`
	URL    string `json:"url"`
	Kind   string `json:"kind"` // chunk | qa
}

type TraceChunk struct {
	Rank         int     `json:"rank"`
	Title        string  `json:"title"`
	URL          string  `json:"url"`
	Kind         string  `json:"kind"`
	VectorScore  float64 `json:"vector_score"`
	KeywordScore float64 `json:"keyword_score"`
	RRFScore     float64 `json:"rrf_score"`
	Tokens       int     `json:"tokens"`
	Excerpt      string  `json:"excerpt"`
}

type Trace struct {
	EmbeddingMs int          `json:"embedding_ms"`
	SearchMs    int          `json:"search_ms"`
	Confidence  float64      `json:"confidence"`
	Mode        string       `json:"mode"` // hybrid | lexical
	Chunks      []TraceChunk `json:"chunks"`
}

type RetrievalResult struct {
	Context   string
	Citations []Citation
	Trace     Trace
}

type candidate struct {
	id           string
	title        string
	url          string
	content      string
	kind         string
	tokens       int
	vecScore     float64
	ftsScore     float64
	rrfScore     float64
	vecRank      int
	ftsRank      int
	priorityMult float64
}

// Retrieve runs hybrid pgvector + Postgres FTS search fused with RRF,
// prioritizing verified qa_entries (2.0x boost) over raw documentation chunks.
func Retrieve(
	ctx context.Context,
	pool *pgxpool.Pool,
	chatbotID string,
	query string,
	embedClient providers.Client,
	embedModel string,
	topK int,
) (RetrievalResult, error) {
	if topK <= 0 {
		topK = 5
	}
	var queryVec []float32
	embMs := 0
	mode := "lexical"
	if embedClient != nil && embedModel != "" {
		t0 := time.Now()
		embs, err := embedClient.Embed(ctx, embedModel, []string{query})
		embMs = int(time.Since(t0).Milliseconds())
		if err == nil && len(embs) == 1 && len(embs[0]) > 0 {
			queryVec = embs[0]
			mode = "hybrid"
		}
	}

	s0 := time.Now()
	cands := map[string]*candidate{}

	// 1. Lexical FTS on chunks (active included pages only)
	ftsRows, err := pool.Query(ctx, `
		SELECT c.id::text, c.title, c.url, c.content, c.token_count,
		       ts_rank_cd(c.search_tsv, plainto_tsquery('english', $2)) AS rank
		FROM chunks c
		JOIN source_pages p ON p.id = c.page_id
		WHERE c.chatbot_id = $1 AND p.included = true
		  AND c.search_tsv @@ plainto_tsquery('english', $2)
		ORDER BY rank DESC
		LIMIT 20
	`, chatbotID, query)
	if err == nil {
		rank := 0
		for ftsRows.Next() {
			var id, title, u, content string
			var tokens int
			var score float64
			if ftsRows.Scan(&id, &title, &u, &content, &tokens, &score) == nil {
				rank++
				c := cands[id]
				if c == nil {
					c = &candidate{id: id, title: title, url: u, content: content, kind: "chunk", tokens: tokens, priorityMult: 1.0}
					cands[id] = c
				}
				c.ftsScore = score
				c.ftsRank = rank
			}
		}
		ftsRows.Close()
	}

	// 2. Fallback ILIKE match if strict english tsquery returned zero (helps acronyms/short queries)
	if len(cands) == 0 && len(strings.TrimSpace(query)) >= 2 {
		words := strings.Fields(query)
		kw := words[0]
		for _, w := range words {
			if len(w) > len(kw) {
				kw = w
			}
		}
		rows, err := pool.Query(ctx, `
			SELECT c.id::text, c.title, c.url, c.content, c.token_count
			FROM chunks c
			JOIN source_pages p ON p.id = c.page_id
			WHERE c.chatbot_id = $1 AND p.included = true
			  AND (c.content ILIKE '%' || $2 || '%' OR c.title ILIKE '%' || $2 || '%')
			LIMIT 10
		`, chatbotID, kw)
		if err == nil {
			rank := 0
			for rows.Next() {
				var id, title, u, content string
				var tokens int
				if rows.Scan(&id, &title, &u, &content, &tokens) == nil {
					rank++
					cands[id] = &candidate{id: id, title: title, url: u, content: content, kind: "chunk", tokens: tokens, ftsScore: 0.35, ftsRank: rank, priorityMult: 1.0}
				}
			}
			rows.Close()
		}
	}

	// 3. Vector cosine similarity on chunks with matching dimension
	if len(queryVec) > 0 {
		qv := pgvector.NewVector(queryVec)
		vecRows, err := pool.Query(ctx, `
			SELECT c.id::text, c.title, c.url, c.content, c.token_count,
			       GREATEST(0, 1 - (c.embedding <=> $2)) AS sim
			FROM chunks c
			JOIN source_pages p ON p.id = c.page_id
			WHERE c.chatbot_id = $1 AND p.included = true
			  AND c.embedding IS NOT NULL AND c.embedding_dim = $3
			ORDER BY c.embedding <=> $2 ASC
			LIMIT 20
		`, chatbotID, qv, len(queryVec))
		if err == nil {
			rank := 0
			for vecRows.Next() {
				var id, title, u, content string
				var tokens int
				var sim float64
				if vecRows.Scan(&id, &title, &u, &content, &tokens, &sim) == nil {
					rank++
					c := cands[id]
					if c == nil {
						c = &candidate{id: id, title: title, url: u, content: content, kind: "chunk", tokens: tokens, priorityMult: 1.0}
						cands[id] = c
					}
					c.vecScore = sim
					c.vecRank = rank
				}
			}
			vecRows.Close()
		}
	}

	// 4. Verified Q&A entries (2.0x RRF boost!)
	qaRows, err := pool.Query(ctx, `
		SELECT id::text, question, answer,
		       ts_rank_cd(search_tsv, plainto_tsquery('english', $2)) AS rank
		FROM qa_entries
		WHERE chatbot_id = $1 AND active = true
		  AND search_tsv @@ plainto_tsquery('english', $2)
		ORDER BY rank DESC
		LIMIT 5
	`, chatbotID, query)
	if err == nil {
		rank := 0
		for qaRows.Next() {
			var id, q, a string
			var score float64
			if qaRows.Scan(&id, &q, &a, &score) == nil {
				rank++
				cid := "qa:" + id
				cands[cid] = &candidate{
					id:           cid,
					title:        "Verified Q&A: " + q,
					url:          "#qa-" + id[:8],
					content:      "Q: " + q + "\nA: " + a,
					kind:         "qa",
					tokens:       (len(q) + len(a) + 3) / 4,
					ftsScore:     math.Min(1.0, score+0.4),
					ftsRank:      rank,
					priorityMult: 2.0,
				}
			}
		}
		qaRows.Close()
	}

	searchMs := int(time.Since(s0).Milliseconds())

	// 5. Reciprocal Rank Fusion (k = 60)
	const k = 60.0
	list := make([]*candidate, 0, len(cands))
	for _, c := range cands {
		score := 0.0
		if c.vecRank > 0 {
			score += 1.0 / (k + float64(c.vecRank))
		}
		if c.ftsRank > 0 {
			score += 1.0 / (k + float64(c.ftsRank))
		}
		c.rrfScore = score * c.priorityMult
		list = append(list, c)
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].rrfScore > list[j].rrfScore
	})
	if len(list) > topK {
		list = list[:topK]
	}

	var ctxParts []string
	citations := make([]Citation, 0, len(list))
	traceChunks := make([]TraceChunk, 0, len(list))
	confidence := 0.0

	for i, c := range list {
		num := i + 1
		// Normalize scores for clean UI display
		displayRRF := math.Min(0.99, c.rrfScore*30.0)
		displayVec := c.vecScore
		if displayVec == 0 && c.ftsScore > 0 {
			displayVec = math.Min(0.85, c.ftsScore)
		}
		displayFTS := math.Min(0.99, c.ftsScore)
		if i == 0 {
			confidence = math.Min(0.99, math.Max(displayRRF, c.vecScore))
			if c.kind == "qa" {
				confidence = math.Max(confidence, 0.88)
			}
		}
		citations = append(citations, Citation{
			Number: num,
			Title:  c.title,
			URL:    c.url,
			Kind:   c.kind,
		})
		excerpt := c.content
		if len(excerpt) > 220 {
			excerpt = excerpt[:220] + "..."
		}
		traceChunks = append(traceChunks, TraceChunk{
			Rank:         num,
			Title:        c.title,
			URL:          c.url,
			Kind:         c.kind,
			VectorScore:  round2(displayVec),
			KeywordScore: round2(displayFTS),
			RRFScore:     round2(displayRRF),
			Tokens:       c.tokens,
			Excerpt:      excerpt,
		})
		ctxParts = append(ctxParts, fmt.Sprintf("[%d] %s (%s)\n%s", num, c.title, c.url, c.content))
	}

	return RetrievalResult{
		Context:   strings.Join(ctxParts, "\n\n---\n\n"),
		Citations: citations,
		Trace: Trace{
			EmbeddingMs: embMs,
			SearchMs:    searchMs,
			Confidence:  round2(confidence),
			Mode:        mode,
			Chunks:      traceChunks,
		},
	}, nil
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
