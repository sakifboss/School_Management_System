# School Management System

A multi-tenant School Management System for schools in Bangladesh.

- **Backend:** Go (chi, PostgreSQL 16, pgx, sqlc, golang-migrate, Redis + asynq)
- **Frontend:** React 19 + Vite + TypeScript, TanStack Router/Query/Table, shadcn/ui, Tailwind v4
- **Contract:** [`backend/api/openapi.yaml`](backend/api/openapi.yaml) → generated frontend types

## Repository layout

| Path | What |
|---|---|
| [`backend/`](backend/) | Go API ([README](backend/README.md)) |
| [`frontend/`](frontend/) | React app ([README](frontend/README.md)) |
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

### MVP features (backend `v1.0.0`)

- Multi-tenant schools, JWT login with rotating refresh cookie, roles and permission strings, append-only audit log
- Academic years, classes, sections, subjects (CQ/MCQ/practical parts)
- Admission (student + guardians + enrollment in one step), CSV import, documents, promotion
- Staff, logins, teacher-subject assignments and class teachers; teachers only see their own sections
- Daily attendance per section with edit rules, daily/monthly reports and CSV
- Exams, marks entry by the assigned teacher, Bangladesh GPA 5.00 engine, merit lists, Bangla marksheet PDF
- Fees: heads and structures, idempotent monthly invoices, payments with money receipt PDF, discounts, dues and collections
- Notice board targeted by role/class/section with attachments; admin, teacher and accountant dashboards
- An end-to-end test (`backend/internal/app/mvp_test.go`) walks one school through all of it over HTTP

Module notes: [`docs/modules/`](docs/modules/).

## Quick start

```bash
docker compose up -d postgres redis headless-shell
cd backend
cp .env.example .env
make migrate-up      # Windows without GNU make: mingw32-make migrate-up
make seed            # demo school, users and data
make dev             # or: make run
curl localhost:8080/readyz
```

Frontend (in a second terminal, see [frontend/README.md](frontend/README.md)):

```bash
cd frontend
npm ci
npm run dev          # http://localhost:15173
```

## Deploy

- **Free demo** (no card): web app on Vercel, API on Render, database on Neon — step by step in
  [docs/DEPLOY-FREE.md](docs/DEPLOY-FREE.md). PDFs and kept uploads need a real server.
