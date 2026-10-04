package auth

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// PrincipalLoader loads the current roles and permissions of a user.
// The auth module implements it; this package only depends on the interface,
// which keeps platform code free of module and database imports.
type PrincipalLoader interface {
	// LoadPrincipal must fail if the user no longer exists, is inactive, or
	// does not belong to schoolID.
	LoadPrincipal(ctx context.Context, userID uuid.UUID, schoolID *uuid.UUID) (*Principal, error)
}

var (
	errMissingToken = httpx.NewError(http.StatusUnauthorized, httpx.CodeUnauthorized, "missing bearer token")
	errBadToken     = httpx.NewError(http.StatusUnauthorized, "invalid_token", "access token is invalid or expired")
)

// Authenticate verifies "Authorization: Bearer <jwt>", loads the principal
// fresh from the database (so disabled users and removed roles take effect
// immediately) and stores both the principal and the tenant in the context.
func Authenticate(issuer *TokenIssuer, loader PrincipalLoader) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw, ok := bearerToken(r)
			if !ok {
				httpx.Error(w, r, errMissingToken)
				return
			}
			claims, err := issuer.Parse(raw)
			if err != nil {
				httpx.Error(w, r, errBadToken)
				return
			}
			p, err := loader.LoadPrincipal(r.Context(), claims.UserID, claims.SchoolID)
			if err != nil {
				// AppErrors (e.g. 401 for a disabled user) pass through;
				// anything else becomes a logged 500.
				httpx.Error(w, r, err)
				return
			}

			ctx := WithPrincipal(r.Context(), p)
			if p.SchoolID != nil {
				ctx = tenant.WithSchoolID(ctx, *p.SchoolID)
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// RequirePermission rejects the request with 403 unless the principal holds
// every listed permission. It must run after Authenticate.
func RequirePermission(perms ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p := FromContext(r.Context())
			if p == nil {
				httpx.Error(w, r, httpx.ErrUnauthorized)
				return
			}
			if missing := slices.DeleteFunc(slices.Clone(perms), p.Has); len(missing) > 0 {
				httpx.Error(w, r, httpx.ErrForbidden.WithDetails(map[string]any{"missing_permissions": missing}))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func bearerToken(r *http.Request) (string, bool) {
	h := r.Header.Get("Authorization")
	scheme, token, ok := strings.Cut(h, " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || strings.TrimSpace(token) == "" {
		return "", false
	}
	return strings.TrimSpace(token), true
}
