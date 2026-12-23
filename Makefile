.PHONY: dev worker frontend-install check migrate-up migrate-down sqlc-generate

dev:
	node scripts/dev.mjs

worker:
	cd backend && go run ./cmd/worker

frontend-install:
	cd frontend && npm install

migrate-up:
	docker compose --profile tools run --rm migrate up

migrate-down:
	docker compose --profile tools run --rm migrate down 1

sqlc-generate:
	docker run --rm -v "$(CURDIR)/backend:/src" -w /src sqlc/sqlc:1.28.0 generate

check:
	cd backend && gofmt -l ./cmd/api/main.go ./cmd/worker/main.go && go test ./...
	cd frontend && npm run typecheck && npm run lint && npm run format:check
