.PHONY: build-widget build-web copy-assets test build dev seed-demo migrate clean

build-widget:
	cd widget && npm ci --no-audit --no-fund && npm run build
	@SIZE=$$(gzip -c widget/dist/widget.js | wc -c | tr -d ' '); \
	echo "widget.js gzipped size: $$SIZE bytes"; \
	if [ $$SIZE -gt 25600 ]; then echo "ERROR: widget.js exceeds 25KB gzip budget"; exit 1; fi

build-web:
	cd web && npm ci --no-audit --no-fund && npm run build

copy-assets:
	rm -rf internal/webui/dist internal/webui/widget
	mkdir -p internal/webui/dist internal/webui/widget
	cp -r web/dist/* internal/webui/dist/
	cp widget/dist/widget.js internal/webui/widget/widget.js
	touch internal/webui/dist/.gitkeep internal/webui/widget/.gitkeep

test:
	go vet ./...
	go test -v ./...

build: build-widget build-web copy-assets
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o ./sitelm ./cmd/sitelm

migrate:
	./sitelm migrate

seed-demo:
	./sitelm seed-demo

dev:
	./sitelm serve

clean:
	rm -rf ./sitelm web/dist widget/dist
