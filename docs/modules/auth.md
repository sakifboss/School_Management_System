# Auth module (Phase 1)

Owns **schools, users, roles, permissions, sessions and password resets**.
Code: `backend/internal/modules/auth/`. Shared primitives live in
`internal/platform/{auth,tenant,audit}`.

## Tables

| Table | Notes |
|---|---|
| `schools` | Tenants. `code` is a unique slug (case-insensitive), used for subdomains in Phase 18. |
| `users` | `school_id` NULL only for platform users (super_admin). Email is globally unique (case-insensitive) because it is the login. Soft delete. |
| `permissions` | Global list of permission strings (`users:write`). Added by migrations, never by the API. |
| `roles` | `school_id` NULL = built-in system role shared by all schools; non-NULL = a school's custom role. |
| `role_permissions`, `user_roles` | Many-to-many. `user_roles.school_id` is denormalized for tenant-scoped queries. |
| `refresh_tokens` | SHA-256 hash of the token, `family_id` per login, `replaced_by` for rotation. |
| `password_reset_tokens` | Hashed, 30 min, single use. |
| `audit_logs` | Append-only (DB trigger blocks UPDATE/DELETE). Written via `platform/audit`. |

## Endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/v1/auth/login` | public | Returns access token JSON + sets `refresh_token` cookie |
| POST | `/api/v1/auth/refresh` | cookie | Rotates the cookie; reuse of an old token revokes the family |
| POST | `/api/v1/auth/logout` | cookie | Revokes the session; always 204 |
| POST | `/api/v1/auth/forgot-password` | public | Always 202; link printed in the API log (console notifier) |
| POST | `/api/v1/auth/reset-password` | public | Signs out every session |
| POST | `/api/v1/auth/change-password` | bearer | Keeps the current session, signs out the rest |
| GET | `/api/v1/me` | bearer | User, school, roles, permissions |

`/me` and `change-password` are self-service, so they require authentication
but no extra permission. Every business route from Phase 2 on uses
`auth.RequirePermission("module:action")`.

## How a request is authenticated

1. `auth.Authenticate` parses `Authorization: Bearer <jwt>` (HS256, 15 min, `sub` = user, `sid` = school).
2. It calls `LoadPrincipal(user, school)` which re-reads the user **scoped to the token's school**, checks the user and school are active, and loads roles + permissions. Disabling a user or removing a role takes effect on the next request.
3. The principal and `tenant.SchoolID` go into the context. Services read the school only via `tenant.SchoolID(ctx)` — never from the body.

## Refresh token rotation

```
login        -> T1 (family F)
refresh(T1)  -> T2 (family F), T1.revoked_at set, T1.replaced_by = T2
refresh(T1)  -> reuse detected -> every token in F revoked -> 401
```
`SELECT ... FOR UPDATE` makes concurrent refreshes with the same token safe: exactly one wins.

## Using it from other modules

```go
// Route registration
r.With(authn, auth.RequirePermission("attendance:write")).Post("/attendance", h.mark)

// In a service
schoolID, err := tenant.SchoolID(ctx)        // 403 tenant_required if missing
p := auth.FromContext(ctx)                    // current user, roles, permissions

// Audited change, in the same transaction
audit.Record(ctx, tx, audit.Entry{Action: "update", Entity: "marks", EntityID: &id, Before: old, After: updated})
```

Adding permissions for a new module: write a migration that inserts into
`permissions` and maps them to the system roles in `role_permissions`.

## Seed data (`make seed`)

| School | Email | Password | Role |
|---|---|---|---|
| Dhaka Model School (`dms`) | admin@dms.edu.bd | Admin@12345 | school_admin |
| | teacher@dms.edu.bd | Teacher@12345 | teacher |
| | accountant@dms.edu.bd | Accountant@12345 | accountant |
| | student@dms.edu.bd | Student@12345 | student (Rafiq Islam, 6-A) |
| | parent@dms.edu.bd | Parent@12345 | guardian (Jamal Islam: Rafiq 6-A, Sumaiya 9-A) |
| Chattogram Ideal School (`cis`) | admin@cis.edu.bd | Admin@12345 | school_admin |

## Config

`JWT_SECRET` (required, ≥ 32 chars), `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`,
`RESET_TOKEN_TTL`, `BCRYPT_COST`, `COOKIE_SECURE` (false only for local HTTP),
`FRONTEND_URL`.
