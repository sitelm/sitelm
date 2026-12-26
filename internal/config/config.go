package config

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port               string
	DatabaseURL        string
	SecretKey          []byte
	AppURL             string
	CrawlConcurrency   int
	EmbeddingBatchSize int
	RateLimitPerMin    int
	SecureCookies      bool
}

func Load() *Config {
	port := env("PORT", "8080")
	dbURL := env("DATABASE_URL", "postgres://localhost:5432/sitelm_dev?sslmode=disable")
	appURL := strings.TrimRight(env("APP_URL", "http://localhost:"+port), "/")

	rawSecret := os.Getenv("SITELM_SECRET_KEY")
	var key []byte
	if rawSecret == "" {
		log.Println("WARN: SITELM_SECRET_KEY not set; generating ephemeral key for this process (set SITELM_SECRET_KEY in production)")
		key = make([]byte, 32)
		if _, err := rand.Read(key); err != nil {
			panic(err)
		}
	} else if decoded, err := hex.DecodeString(rawSecret); err == nil && len(decoded) == 32 {
		key = decoded
	} else {
		sum := sha256.Sum256([]byte(rawSecret))
		key = sum[:]
	}

	return &Config{
		Port:               port,
		DatabaseURL:        dbURL,
		SecretKey:          key,
		AppURL:             appURL,
		CrawlConcurrency:   envInt("CRAWL_CONCURRENCY", 4),
		EmbeddingBatchSize: envInt("EMBEDDING_BATCH_SIZE", 32),
		RateLimitPerMin:    envInt("RATE_LIMIT_PER_MIN", 20),
		SecureCookies:      strings.HasPrefix(appURL, "https://"),
	}
}

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}
