# Security Policy

## Reporting a Vulnerability

If you discover a security issue in SiteLM, please do **not** open a public GitHub issue. Report it privately via GitHub Security Advisories or email the maintainers with reproduction steps and impact details.

## Built-in Security Practices

- Passwords are hashed with **Argon2id**.
- Provider API keys, webhook signing secrets, and tool auth headers are encrypted at rest with **AES-256-GCM** using `SITELM_SECRET_KEY`.
- Public API keys (`slm_live_*`) are shown once and stored strictly as **SHA-256** hashes.
- Session cookies use `HttpOnly`, `SameSite=Lax`, and configurable `Secure` flags.
- Outbound webhooks include **HMAC-SHA256** signatures.
- Production container runs as a non-root user (`UID 10001`).
