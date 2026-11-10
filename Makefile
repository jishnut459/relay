.PHONY: api worker frontend-install frontend-dev check

api:
	cd backend && go run ./cmd/api

worker:
	cd backend && go run ./cmd/worker

frontend-install:
	cd frontend && npm install

frontend-dev:
	cd frontend && npm run dev

check:
	cd backend && gofmt -l ./cmd/api/main.go ./cmd/worker/main.go && go test ./...
	cd frontend && npm run typecheck && npm run lint && npm run format:check
