# School Management System — Web

React frontend for the School Management System. It talks only to the Go API described in
[`../backend/api/openapi.yaml`](../backend/api/openapi.yaml). Rules for working here: [`CLAUDE.md`](CLAUDE.md).

**Stack:** Vite 8 · React 19 · TypeScript 5.9 (strict, `noUncheckedIndexedAccess`) · TanStack Router (file-based) +
Query + Table · Tailwind CSS v4 + shadcn/ui (Radix) · react-i18next (bn/en) · openapi-fetch · Zod · Vitest + MSW ·
Playwright.

## Run it

Needs Node **22 LTS** (20.19+ works) and the API running on `:8080` (see the root README).

```bash
cd frontend
npm ci
npm run dev          # http://localhost:15173  (/api is proxied to :8080)
```

The dev server uses port **15173**, not Vite's 5173: Windows often reserves 5141–5240 for Hyper-V (the same reason
Postgres, Redis and Chrome use 15433 / 16379 / 19222).

## Scripts

| Script | What |
|---|---|
| `npm run dev` | Dev server with hot reload, router + query devtools |
| `npm run build` | Generate routes, type-check, production build to `dist/` |
| `npm run gen:api` | Regenerate `src/lib/api/schema.d.ts` from `openapi.yaml` (commit the result) |
| `npm run lint` / `format` / `format:check` | ESLint / Prettier |
| `npm run typecheck` | `tsc` without emitting |
| `npm test` | Vitest unit + component tests (MSW mocks the API) |
| `npm run test:e2e` | Playwright on the production build (desktop + mobile). First time: `npx playwright install chromium` |

CI (`.github/workflows/frontend.yml`) runs: gen:api diff check, lint, format check, typecheck, tests, build, e2e.

## Layout

```
src/
  routes/          file-based routes (TanStack Router); _app = dashboard, _auth = sign-in pages, _portal = guardian/student
  features/<mod>/  api.ts (queries/mutations: the only place that calls the API), components/, schemas.ts
  components/
    ui/            shadcn components (added with the CLI)
    common/        DataTable, PageHeader, EmptyState, ErrorState, ConfirmDialog, MoneyText, DateText
    layout/        sidebar, topbar, portal bottom nav, theme + language switchers
  lib/
    api/           typed client, generated schema.d.ts, ApiError, file downloads
    format/        taka (poisha → ৳ with lakh grouping), Dhaka dates, Bangla numerals
    i18n.ts, theme.ts, query-client.ts, search.ts (URL list params)
  locales/         bn.json, en.json (same keys; a test checks)
```

## Conventions

- Server data only in TanStack Query; keys are `[module, entity, params]`.
- No hardcoded UI text: every string is an i18n key (`t('...')` keys are type-checked against `en.json`).
- Money arrives as integer poisha and is shown with `<MoneyText>` / `formatTaka`; dates with `<DateText>`.
- Lists keep `page`, `page_size`, `q` and filters in the URL (`listSearchSchema`).
- Files (PDF/CSV) are fetched as blobs and saved with the `Content-Disposition` filename.
