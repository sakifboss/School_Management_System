# School Management System

A multi-tenant School Management System for schools in Bangladesh.

- **Backend:** Go (chi, PostgreSQL 16, pgx, sqlc, golang-migrate, Redis + asynq)
- **Frontend:** React 19 + Vite + TypeScript, TanStack Router/Query/Table, shadcn/ui, Tailwind v4
- **Contract:** [`backend/api/openapi.yaml`](backend/api/openapi.yaml) → generated frontend types

## Repository layout

| Path | What |
|---|---|
| [`backend/`](backend/) | Go API ([README](backend/README.md)) |
| [`frontend/`](frontend/) | React app (from WEB 0) |
| [`docs/`](docs/) | Module docs and learning notes |
| `docker-compose.yml` | Local Postgres, Redis, headless Chrome (and the API with `--profile full`) |

## Roadmap

| Level | Phases | Tag |
|---|---|---|
| MVP | 0–8: scaffold, auth/RBAC, academics, students, staff, attendance, results, fees, notices | `v1.0.0` |
| Intermediate | 9–13: timetable, portal, notifications, online payments, extras | `v2.0.0` |
| Advanced | 14–17: payroll/accounting, transport/hostel/inventory, online exams, hardening | `v3.0.0` |
| Pro | 18–21: SaaS, analytics, AI features, production readiness | `v4.0.0` |

See [CHANGELOG.md](CHANGELOG.md) for what is done.

## Quick start

```bash
docker compose up -d postgres redis
cd backend
cp .env.example .env
make migrate-up      # Windows without GNU make: mingw32-make migrate-up
make dev             # or: make run
curl localhost:8080/readyz
```
