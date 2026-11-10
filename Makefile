.PHONY: api worker frontend-install frontend-dev check migrate-up migrate-down sqlc-generate

api:
	cd backend && go run ./cmd/api

worker:
	cd backend && go run ./cmd/worker

frontend-install:
	cd frontend && npm install

frontend-dev:
	cd frontend && npm run dev

migrate-up:
	docker compose --profile tools run --rm migrate up

migrate-down:
	docker compose --profile tools run --rm migrate down 1

sqlc-generate:
	docker run --rm -v "$(CURDIR)/backend:/src" -w /src sqlc/sqlc:1.28.0 generate

check:
	cd backend && gofmt -l ./cmd/api/main.go ./cmd/worker/main.go && go test ./...
	cd frontend && npm run typecheck && npm run lint && npm run format:check
