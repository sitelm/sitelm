# Stage 1: Build standalone Preact Shadow-DOM embed widget (<25KB gzipped)
FROM node:22-alpine AS widget-builder
WORKDIR /src/widget
COPY widget/package*.json ./
RUN npm ci --no-audit --no-fund
COPY widget/ ./
RUN npm run build

# Stage 2: Build React 19 + Tailwind CSS v4 admin dashboard
FROM node:22-alpine AS web-builder
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# Stage 3: Compile single static Go binary with embedded UI + widget
FROM golang:1.27-alpine AS go-builder
WORKDIR /src
ENV GOTOOLCHAIN=auto
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY pkg/ ./pkg/
COPY --from=web-builder /src/web/dist/ ./internal/webui/dist/
COPY --from=widget-builder /src/widget/dist/widget.js ./internal/webui/widget/widget.js
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/sitelm ./cmd/sitelm

# Stage 4: Minimal non-root runtime image
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata && \
    adduser -D -u 10001 sitelm
USER sitelm
WORKDIR /home/sitelm
COPY --from=go-builder /out/sitelm /usr/local/bin/sitelm
EXPOSE 8080
ENV PORT=8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["sitelm"]
CMD ["serve"]
