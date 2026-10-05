# Backend (Go API)

Read [CLAUDE.md](CLAUDE.md) for the architecture rules. Module notes live in [`../docs/modules/`](../docs/modules/).

## Prerequisites

Go 1.26+, Docker, and these CLIs on your PATH (`~/go/bin`):

```bash
go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@latest
go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@latest
go install github.com/air-verse/air@latest
# sqlc: download a release binary from https://github.com/sqlc-dev/sqlc/releases
# (go install needs a 64-bit C compiler on Windows)
```

On Windows without GNU make, use `mingw32-make` wherever this README says `make`.

## Run locally

```bash
# from the repo root
docker compose up -d postgres redis

cd backend
cp .env.example .env
make migrate-up
make seed           # demo schools and users (see docs/modules/auth.md)
make dev            # live reload with air; `make run` for a plain run
```

Then open http://localhost:8080/docs (Swagger UI, dev only) or:

```bash
curl localhost:8080/healthz   # {"status":"ok"}
curl localhost:8080/readyz    # {"status":"ok","checks":{"postgres":"up","redis":"up"}}
```

Run the whole stack in containers instead: `docker compose --profile full up -d --build`.

## Make targets

| Target | What it does |
|---|---|
| `run` / `dev` | Start the API (dev = air live reload) |
| `build` | Build `bin/api` |
| `test` | All tests incl. testcontainers integration tests (Docker required) |
| `test-short` | Unit tests only |
| `lint` / `fmt` | golangci-lint |
| `sqlc` | Generate Go from `internal/modules/*/queries` (from Phase 1) |
| `migrate-up` / `migrate-down` | Apply / roll back one migration |
| `migrate-create name=x` | New sequential migration pair |
| `seed` | Load demo data |

## Manual API testing

Demo login: `admin@dms.edu.bd` / `Admin@12345` (more users in [docs/modules/auth.md](../docs/modules/auth.md#seed-data-make-seed)).

- **Swagger UI:** http://localhost:8080/docs → `POST /api/v1/auth/login` → copy `access_token` → **Authorize** → try any endpoint.
- **Any HTTP client** (Thunder Client free, curl): send `Authorization: Bearer <access_token>`.
- **Bruno:** open the `api/bruno/` folder and pick the `local` environment.
