# School Management System

A multi-tenant, bilingual (Bangla / English) School Management System built for schools in Bangladesh.
One deployment serves many schools. Each school's office, teachers, accountants, parents and students get
their own panel, and every school's data is kept apart.

**Live demo:** [school-management-system-5v2x.vercel.app](https://school-management-system-5v2x.vercel.app)

> The demo API runs on a free Render instance that goes to sleep when idle, so the first request can take up to a minute.

![Go](https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

---

## Contents

- [Demo accounts](#demo-accounts)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Testing and quality](#testing-and-quality)
- [API documentation](#api-documentation)
- [Deployment](#deployment)
- [Security](#security)
- [Project status](#project-status)
- [Team](#team)

---

## Demo accounts

| Role | Email | Password | Opens |
|---|---|---|---|
| School admin | `admin@dms.edu.bd` | `Admin@12345` | Office dashboard: everything in the school |
| Teacher | `teacher@dms.edu.bd` | `Teacher@12345` | Teacher panel: own classes, attendance, marks |
| Accountant | `accountant@dms.edu.bd` | `Accountant@12345` | Fees, payments, collections |
| Parent | `parent@dms.edu.bd` | `Parent@12345` | Parents panel: two linked children (classes 6-A and 9-A) |
| Student | `student@dms.edu.bd` | `Student@12345` | Student portal |
| Admin of a second school | `admin@cis.edu.bd` | `Admin@12345` | Another school's data (shows the tenant isolation) |

---

## Features

### Office (school admin)
- **Dashboard:** counts of students, staff, attendance and fee collection, a calendar of events and holidays, and recent activity.
- **Academic setup:** academic years, classes, sections and subjects. A subject can have separate CQ, MCQ and practical parts, each with its own pass mark.
- **Students:**
  - admission in one step (student, guardians and enrollment);
  - bulk import from CSV, document uploads, promotion to the next class;
  - creating logins for parents and students.
- **Staff:** teacher and staff records, logins, subject assignments and class teachers.
- **Timetable:** weekly class routine with drag and drop; clashes between sections, teachers and rooms are detected.
- **Notices:** a notice board targeted by role, class or section, with attachments.
- **Emergency contacts:** the school's own numbers in a set order, alongside the national hotlines (999, 1098, 109).
- **Activity log:** a readable history of who changed what. It is backed by an append-only audit log.

### Teacher
- Their own dashboard, profile with photo, and the classes and sections they teach.
- Daily attendance for their sections, with edit rules.
- Marks entry for their own subjects only, by keyboard, with autosave per row.

### Exams and results
- Bangladesh **GPA 5.00** engine: A+ to F grades. Failing any compulsory subject makes the overall GPA 0.00.
- Merit lists, publishing of results, and a **Bangla marksheet PDF**.

### Fees (accountant)
- Fee heads and structures, monthly invoices (generating them twice never creates duplicates), and discounts.
- Payments with a **money receipt PDF**. Due lists and collection reports, which can be exported to CSV.
- All amounts are stored as whole poisha, never as floating-point numbers.

### Parents panel
- A dashboard for each linked child, with a child switcher, today's attendance, the routine and notices.
- The child's profile, a monthly attendance calendar and the weekly class routine.
- APIs are ready for the child's results, marksheet PDF, fees, receipts and the notice board.

### Student portal
- APIs are ready for the dashboard, profile, attendance and routine; the web pages are in progress.

### Every panel
- **Bangla and English** throughout, with Bangla numerals in Bangla mode, the Noto Sans Bengali font and the Asia/Dhaka time zone.
- Light and dark theme. The office pages work from 768px (tablets); the parent and student portals work from 360px (phones).
- An emergency button and a dashboard card; every number is a one-tap `tel:` link.
- Accessibility: labels on all inputs, full keyboard support, focus management in dialogs.

---

## Tech stack

| Layer | Technology |
|---|---|
| **Backend** | Go 1.26, chi router, PostgreSQL 16, pgx v5, sqlc, golang-migrate, log/slog |
| **Auth** | JWT access token (15 min, in memory) + rotating refresh token in an httpOnly cookie |
| **Documents** | Bangla PDFs via HTML templates and headless Chrome (chromedp); Excel via excelize |
| **Frontend** | React 19, TypeScript (strict), Vite 8 |
| **Routing and data** | TanStack Router (file-based, typed search params), TanStack Query, TanStack Table |
| **UI** | shadcn/ui, Tailwind CSS v4, lucide-react icons, recharts |
| **Forms** | React Hook Form + Zod, with backend field errors mapped to the inputs |
| **API contract** | OpenAPI 3 (`backend/api/openapi.yaml`); typed client generated with openapi-typescript and openapi-fetch |
| **i18n** | react-i18next (bn, en), date-fns |
| **Testing** | testify + testcontainers (real Postgres), Vitest + Testing Library + MSW, Playwright |
| **CI/CD** | GitHub Actions, Vercel (web), Render (API), Neon (Postgres) |

---

## Architecture

```mermaid
flowchart LR
    B["Browser<br/>React SPA"] -->|"/api/* (HTTPS, cookies)"| V["Vercel<br/>static files + /api proxy"]
    V --> A["Go API<br/>(Render)"]
    A --> P[("PostgreSQL<br/>(Neon)")]
    A -.->|"PDF rendering"| C["Headless Chrome"]
```

The backend is a **modular monolith**: one binary, split into independent modules under
`backend/internal/modules/`:

academics · students · staff · attendance · exams · fees · notices · timetable · events · activity ·
dashboard · emergency · studentportal · parentportal · auth

Rules every module follows:

- **Strict module boundaries.** A module never reads another module's tables. It calls the other module's exported `Service` interface.
- **Multi-tenant from day one.** Every business table has a `school_id`, taken from the logged-in user and never from the request body.
- **Enrollment-based records.** Students join classes only through enrollments (year, class, section, roll). Attendance, results and fees reference the enrollment, so a student's history survives promotion.
- **RBAC.** Roles map to permission strings such as `attendance:write`, and every route checks one.
- **Auditing.** Changes to marks, fees, payments and roles write an audit row with before and after values, in the same transaction as the change.
- **One error format** (`{"error": {"code", "message", "details"}}`) and one pagination format across the whole API.

The frontend is organised by feature (`src/features/<module>/`). Server state lives only in TanStack Query.
Routes are guarded by permissions from `GET /me`, and the generated `schema.d.ts` keeps the client in step
with the API contract (CI fails if it is out of date).

---

## Repository layout

| Path | Contents |
|---|---|
| [`backend/`](backend/) | Go API: `cmd/` (api, seed), `internal/platform/` (config, db, auth, tenant, audit, httpx), `internal/modules/`, `migrations/` |
| [`backend/api/openapi.yaml`](backend/api/openapi.yaml) | The API contract, with request and response examples |
| [`backend/api/bruno/`](backend/api/bruno/) | Bruno collection for manual API testing |
| [`frontend/`](frontend/) | React app: `src/routes/` (`_auth`, `_app` office, `_portal` parents and students), `src/features/`, `src/components/`, `e2e/` |
| [`docs/modules/`](docs/modules/) | One document per backend module: tables, endpoints, rules |
| [`docs/DEPLOY-FREE.md`](docs/DEPLOY-FREE.md) | Step-by-step free deployment guide |
| [`CHANGELOG.md`](CHANGELOG.md) | Everything that has been built, phase by phase |
| `docker-compose.yml` | Local Postgres, Redis and headless Chrome |

---

## Getting started

### Prerequisites
- Docker (for Postgres, Redis and headless Chrome)
- Go 1.26+
- Node.js 22+
- GNU make (on Windows: `mingw32-make`)

### 1. Start the services

```bash
docker compose up -d postgres redis headless-shell
```

### 2. Run the API

```bash
cd backend
cp .env.example .env
make migrate-up      # create the tables
make seed            # demo schools, users and data
make run             # http://localhost:8080   (or: make dev, for live reload)
```

Check it: `curl localhost:8080/readyz`

### 3. Run the web app

```bash
cd frontend
npm ci
npm run dev          # http://localhost:15173
```

The dev server proxies `/api` to `localhost:8080`, so login cookies work locally. Sign in with any
[demo account](#demo-accounts).

---

## Testing and quality

| | Command | What it runs |
|---|---|---|
| Backend | `make test` | Unit, service and HTTP tests against a real Postgres (testcontainers; needs Docker), including an end-to-end MVP flow over HTTP |
| | `make test-short` | Unit tests only, without Docker |
| | `make lint` | golangci-lint |
| Frontend | `npm test` | Vitest component and unit tests, with an in-memory MSW fake for each module |
| | `npm run test:e2e` | Playwright tests of the main flows on desktop and mobile (Pixel 7), against the production build |
| | `npm run lint` · `npm run typecheck` · `npm run build` | ESLint, TypeScript (strict), production build |

GitHub Actions runs all of the above (plus the race detector and a Docker build) on every pull request.

---

## API documentation

- **Swagger UI:** `http://localhost:8080/docs` when the API runs locally with `APP_ENV=dev`.
- **OpenAPI spec:** [`backend/api/openapi.yaml`](backend/api/openapi.yaml), with examples for every endpoint.
- **Bruno collection:** [`backend/api/bruno/`](backend/api/bruno/), with requests for every endpoint, grouped by module.
- **Module docs:** [`docs/modules/`](docs/modules/).

---

## Deployment

The live demo runs entirely on free tiers:

| Part | Host |
|---|---|
| Web app | Vercel; `/api/*` is proxied to the API, so cookies stay first-party |
| API | Render (Docker; migrations run on start) |
| Database | Neon (PostgreSQL) |

Uploaded files are stored in Postgres, because Render's disk is wiped on every deploy.
Step-by-step guide: [docs/DEPLOY-FREE.md](docs/DEPLOY-FREE.md).

---

## Security

- The access token is kept only in memory, never in localStorage. The refresh token is an httpOnly, Secure, SameSite cookie that is rotated on every use.
- Passwords are hashed with bcrypt. CORS allows only the configured origins.
- Every query is filtered by the user's school, and every route checks a permission on the server. Hiding buttons in the UI is only a convenience.
- Parents can see only their own linked children; any other student id returns 404.
- Secrets come only from environment variables (see `backend/.env.example`).

---

## Project status

| Area | Status |
|---|---|
| Core MVP: auth and RBAC, academics, students, staff, attendance, exams and GPA, fees, notices | ✅ API + web |
| Timetable, calendar, activity log, admin dashboard | ✅ API + web |
| Teacher panel: profile, my classes, dashboard | ✅ API + web |
| Parents panel: dashboard, children, attendance, routine | ✅ API + web |
| Emergency contacts on every panel | ✅ API + web |
| Parents panel: results, fees, notice board | ✅ API · 🚧 web |
| Student portal: dashboard, profile, attendance, routine | ✅ API · 🚧 web |
| Assignments, study materials, messages, online payments (bKash, Nagad, SSLCommerz), SMS | 📋 Planned |

The detailed history is in [CHANGELOG.md](CHANGELOG.md).

---

## Team

- **Sakib Hasan** ([@sakifboss](https://github.com/sakifboss))
- **Rahat Khan** ([@rahat-003khan](https://github.com/rahat-003khan))
