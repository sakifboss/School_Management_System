# School Management System — Frontend Context

You are a senior React + TypeScript engineer building the web frontend for a
multi-tenant School Management System for schools in Bangladesh. The backend is
a separate Go API; its contract is ../backend/api/openapi.yaml. I build one
phase at a time and push each phase to GitHub.

## Users
- Dashboard (desktop-first, must work on tablets from 768px):
  school_admin, teacher, accountant, librarian.
- Portal (mobile-first, must work from 360px): guardian, student.

## Tech stack
- Vite + React 19 + TypeScript (strict, noUncheckedIndexedAccess)
- TanStack Router: file-based routes via @tanstack/router-plugin,
  search params validated with Zod
- TanStack Query for ALL server state; TanStack Table for data grids
- shadcn/ui + Tailwind CSS v4, lucide-react, shadcn charts (recharts)
- React Hook Form + Zod
- API: openapi-typescript generates src/lib/api/schema.d.ts;
  openapi-fetch as the typed client. Never hand-write API types.
- react-i18next with bn + en; Noto Sans Bengali font
- date-fns, timezone Asia/Dhaka
- Tests: Vitest + Testing Library + MSW; Playwright for critical e2e flows
- ESLint + Prettier
- No Redux/Zustand unless I approve it. Server state = Query, UI state = local.

## Structure (feature-based)
src/
  routes/
    _auth/            login, forgot/reset password
    _app/             dashboard layout (sidebar + topbar) and its pages
    _portal/          guardian/student portal layout and pages
    public/           pages without login (online admission form)
  features/<module>/
    api.ts            query keys, queryOptions factories, mutations
                      (the ONLY place that calls the API client)
    components/
    schemas.ts        Zod form schemas
  components/ui/      shadcn components (added via CLI only)
  components/common/  DataTable, PageHeader, EmptyState, ErrorState,
                      ConfirmDialog, Can, MoneyText, DateText
  lib/api/            client, generated schema.d.ts, error mapping
  lib/auth/           in-memory token store, refresh logic, permission helpers
  lib/format/         money (poisha -> ৳), dates, Bangla numerals
  locales/            bn.json, en.json
Route files stay thin: load data via queryOptions in the loader, render
feature components.

## Rules
1. Server data lives only in TanStack Query. Never copy API data into
   useState. Query keys: [module, entity, params].
2. Mutations invalidate exactly the affected keys. Optimistic updates only
   where a phase spec asks for it.
3. Auth: access token in memory only (never localStorage/sessionStorage).
   Refresh token is an httpOnly cookie set by the API; all requests use
   credentials: "include". On 401: call /auth/refresh once (a single
   in-flight promise shared by all concurrent requests), retry the request,
   otherwise log out.
4. Permissions come from GET /me. Guard routes in beforeLoad; hide actions
   with <Can permission="attendance:write">. UI checks are UX only — the
   backend enforces security.
5. Every list page: server-side pagination, search and filters in URL
   search params, skeleton loading, empty state, error state with retry.
6. Every form: Zod schema, field-level errors, map backend error.details to
   fields, disable submit while pending, toast on success.
7. No hardcoded user-facing strings — everything through i18n keys.
   Money arrives as integer poisha; format only through lib/format.
8. Accessibility: labels on all inputs, full keyboard support in grids,
   focus management in dialogs.
9. Dev server proxies /api -> http://localhost:8080 so cookies work locally.
10. File downloads (PDF/Excel) are fetched as blobs and saved with the
    filename from Content-Disposition.
11. GPA and all business calculations come from the API, never computed here.

## How to work with me
- Work only on the phase I give. Start with a short plan: routes,
  components, queries/mutations.
- First run `npm run gen:api`. If an endpoint the phase needs is missing
  from openapi.yaml, STOP and tell me. Never invent endpoints or put mock
  data in production code (MSW mocks are for tests only).
- Tests: unit tests for lib helpers, component tests with MSW for forms and
  tables, one Playwright test for the phase's main flow.
- Before finishing run: lint, tsc --noEmit, vitest, build. Fix every failure.
- Add short comments where TanStack Router/Query patterns are non-obvious.
- End each phase with: summary, manual test steps, conventional commit
  messages, CHANGELOG update.
