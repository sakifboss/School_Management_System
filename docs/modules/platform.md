# Platform (Phase 0)

Shared infrastructure under `backend/internal/platform/`. Modules depend on
platform packages; platform never imports a module.

| Package | Responsibility |
|---|---|
| `config` | Loads env vars (and `.env` in dev) into `config.Config`. |
| `logger` | Builds the `slog` logger and sets it as default. |
| `db` | `NewPool` (pgx pool + ping), `MigrateUp` (embedded migrations, used by tests). |
| `httpx` | `JSON`, `Error`, `AppError`, `Decode`/`Validate`, `ParsePage`/`NewList`, `Recoverer`, `RequestLogger`. |
| `server` | Root chi router, global middleware, health checks, dev-only API docs. |
| `storage` | Uploaded files behind the `Storage` interface (Put / Open / Delete by key). `DB` keeps them in Postgres (table `stored_files`, 10 MB backstop per file) and is the default (`STORAGE_DRIVER=db`), because free hosts like Render wipe their disk on every deploy; `Local` keeps them under `STORAGE_DIR` (`STORAGE_DRIVER=local`). An S3/R2 store can be added later without touching modules. |
| `testutil` | `Postgres(t)` starts a migrated Postgres 16 container for integration tests. |

## Conventions every module follows

- **Errors:** services return `*httpx.AppError` (or wrap one with `%w`); handlers call `httpx.Error(w, r, err)`. Any other error becomes a generic 500 and is logged.
- **Error body:** `{"error": {"code": "...", "message": "...", "details": {}}}`. Validation errors use code `validation_failed` (422) with `details` keyed by JSON field name.
- **Request bodies:** `httpx.Decode(w, r, &req)` — JSON only, 1 MiB max, unknown fields rejected, `validate:"..."` tags enforced.
- **Lists:** `p := httpx.ParsePage(r)` → query with `p.Limit()`/`p.Offset()` → `httpx.NewList(items, p, total)`.
- **Tables:** every migration adds `created_at`, `updated_at` and a `set_updated_at()` trigger.

## Endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/healthz` | Always 200 while the process runs. |
| GET | `/readyz` | 200 if Postgres and Redis answer within 2s, else 503 with per-check status. |
| GET | `/api/v1/ping` | Returns `{"message":"pong"}`. |
| GET | `/docs` | Swagger UI (dev only). |

## Local ports

| Service | Host port | Why not the default |
|---|---|---|
| API | 8080 | — |
| Postgres | 15433 | 5432 is often a local Postgres; Windows may reserve 5433-5532 |
| Redis | 16379 | Windows/Hyper-V often reserves 6323–6422 |
| headless-shell | 19222 | Windows sometimes reserves 9222 |
