# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow SemVer.

## [Unreleased]

### Added — Phase 2: Academic setup
- Tables: `academic_years` (one active per school via partial unique index), `classes` (with `numeric_level`), `sections`, `subjects` (CQ/MCQ/practical full + pass marks with DB checks), `class_subjects` (with `is_optional`, `display_order`).
- Permissions `academics:read` / `academics:write` mapped to system roles.
- CRUD endpoints for academic years, classes, sections and subjects; `POST /academic-years/{id}/activate`; `GET /academic-years/active`; `GET/PUT /classes/{id}/subjects` (atomic replace).
- `httpx.Date` (YYYY-MM-DD JSON dates) and `httpx.PathUUID`.
- `testutil.NewAPI` (router + fake principals for module HTTP tests), `testutil.CreateSchool`, `testutil.SchoolCtx`.
- Seed: 2026 active year, Classes 6–10 with sections and SSC-style subjects for Dhaka Model School.

### Removed
- Thunder Client collection (the free tier can't import collections). Use Swagger UI at `/docs` or the Bruno collection.

### Added — Phase 1: Auth, RBAC, tenants, audit
- Tables: `schools`, `users`, `permissions`, `roles`, `role_permissions`, `user_roles`, `refresh_tokens`, `password_reset_tokens`, `audit_logs` (append-only via trigger).
- Built-in system roles (super_admin, school_admin, teacher, student, guardian, accountant, librarian) and Phase 1 permissions seeded by migration.
- Endpoints: `POST /api/v1/auth/{login,refresh,logout,forgot-password,reset-password,change-password}`, `GET /api/v1/me`.
- JWT access tokens (15 min) + rotating refresh tokens in an httpOnly, SameSite=Lax cookie with reuse detection.
- `platform/auth`: password hashing, token issuer, `Authenticate` and `RequirePermission` middleware.
- `platform/tenant`: school ID from the verified token only; `platform/audit`: transactional `Record` helper.
- `httpx.WithRequestMeta` (client IP, user agent, request ID for audit and sessions).
- Seed: two demo schools with admin, teacher and accountant users.
- Tests: tenant isolation, token rotation/reuse/concurrency, password flows, permission checks, HTTP end-to-end.
- Thunder Client and Bruno requests for every auth endpoint.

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
