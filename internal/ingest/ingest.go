package ingest

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pgvector/pgvector-go"
	"github.com/sitelm/sitelm/pkg/providers"
)

type Chunk struct {
	Index      int
	Content    string
	TokenCount int
}

func EstimateTokens(text string) int {
	chars := utf8.RuneCountInString(text)
	if chars == 0 {
		return 0
	}
	return (chars + 3) / 4
}

// SplitMarkdown splits content on heading/paragraph boundaries with overlap.
func SplitMarkdown(markdown string, chunkSize, overlap int) []Chunk {
	if chunkSize <= 0 {
		chunkSize = 1000
	}
	if overlap < 0 || overlap >= chunkSize {
		overlap = 120
	}
	clean := strings.TrimSpace(markdown)
	if clean == "" {
		return nil
	}
	paragraphs := strings.Split(clean, "\n\n")
	var chunks []Chunk
	var buf strings.Builder
	push := func(text string) {
		t := strings.TrimSpace(text)
		if t == "" {
			return
		}
		chunks = append(chunks, Chunk{
			Index:      len(chunks),
			Content:    t,
			TokenCount: EstimateTokens(t),
		})
	}

	for _, p := range paragraphs {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if buf.Len() > 0 && buf.Len()+len(p)+2 > chunkSize {
			cur := buf.String()
			push(cur)
			// Overlap tail
			tail := ""
			if len(cur) > overlap {
				tail = cur[len(cur)-overlap:]
				if sp := strings.Index(tail, " "); sp > 0 && sp < len(tail)-1 {
					tail = tail[sp+1:]
				}
			}
			buf.Reset()
			if tail != "" {
				buf.WriteString(tail)
				buf.WriteString("\n\n")
			}
		}
		if len(p) > chunkSize {
			// Hard-split oversized paragraph
			for start := 0; start < len(p); start += chunkSize - overlap {
				end := start + chunkSize
				if end > len(p) {
					end = len(p)
				}
				push(p[start:end])
				if end == len(p) {
					break
				}
			}
			continue
		}
		if buf.Len() > 0 {
			buf.WriteString("\n\n")
		}
		buf.WriteString(p)
	}
	if buf.Len() > 0 {
		push(buf.String())
	}
	return chunks
}

// ReplacePageChunks atomically swaps chunks for a source_page.
// If embedClient is nil or fails, chunks are still stored with tsvector search active.
func ReplacePageChunks(
	ctx context.Context,
	pool *pgxpool.Pool,
	chatbotID, sourceID, pageID, title, pageURL, markdown string,
	embedClient providers.Client,
	embedModel string,
	batchSize int,
) (int, int, error) {
	chunks := SplitMarkdown(markdown, 1000, 120)
	var vectors [][]float32
	dim := 0
	if embedClient != nil && embedModel != "" && len(chunks) > 0 {
		if batchSize <= 0 {
			batchSize = 32
		}
		vectors = make([][]float32, len(chunks))
		for i := 0; i < len(chunks); i += batchSize {
			end := i + batchSize
			if end > len(chunks) {
				end = len(chunks)
			}
			texts := make([]string, end-i)
			for j := i; j < end; j++ {
				if title != "" {
					texts[j-i] = title + "\n" + chunks[j].Content
				} else {
					texts[j-i] = chunks[j].Content
				}
			}
			embs, err := embedClient.Embed(ctx, embedModel, texts)
			if err == nil && len(embs) == len(texts) {
				for j := range embs {
					vectors[i+j] = embs[j]
					if len(embs[j]) > 0 {
						dim = len(embs[j])
					}
				}
			} else {
				vectors = nil
				break
			}
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM chunks WHERE page_id = $1`, pageID); err != nil {
		return 0, 0, err
	}
	for i, c := range chunks {
		var embArg any
		embDim := 0
		if vectors != nil && i < len(vectors) && len(vectors[i]) > 0 {
			embArg = pgvector.NewVector(vectors[i])
			embDim = len(vectors[i])
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO chunks (chatbot_id, source_id, page_id, chunk_index, title, url, content, token_count, embedding, embedding_dim)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		`, chatbotID, sourceID, pageID, c.Index, title, pageURL, c.Content, c.TokenCount, embArg, embDim)
		if err != nil {
			return 0, 0, err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE source_pages SET chunk_count = $2, updated_at = now() WHERE id = $1`, pageID, len(chunks)); err != nil {
		return 0, 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, 0, err
	}
	return len(chunks), dim, nil
}
