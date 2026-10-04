# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow SemVer.

## [Unreleased]

### Added — Phase 0: Backend scaffold
- Go module layout: `cmd/api`, `cmd/seed`, `internal/platform/{config,logger,db,httpx,server,testutil}`, `migrations`, `api`.
- Env-based config, slog logger (text in dev, JSON otherwise), pgx pool, chi router, graceful shutdown.
- `/healthz` (liveness) and `/readyz` (Postgres + Redis readiness), `/api/v1/ping`.
- Middleware: request ID, request logging, panic recovery (JSON 500), CORS with exact origins + credentials, timeout.
- `httpx`: standard error envelope, `AppError`, pagination (`ParsePage`, `ListResponse[T]`), strict JSON decode + validation with field-level details.
- Migration `000001_init`: `citext` extension and `set_updated_at()` trigger function.
- Makefile (run, dev, build, test, lint, fmt, sqlc, migrate-up/down/create, seed), air live reload, golangci-lint v2 config.
- Multi-stage Dockerfile (distroless, non-root); docker-compose with Postgres, Redis, headless-shell and the API.
- OpenAPI 3.1 skeleton; Swagger UI at `/docs` only when `APP_ENV=dev`.
- Bruno collection and a Thunder Client (Postman-format) collection.
- GitHub Actions: build, vet, race tests with testcontainers, tidy check, golangci-lint, docker build.
