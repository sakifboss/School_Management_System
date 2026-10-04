// Package tenant carries the current school (tenant) through a request.
//
// The school ID is put into the context by the auth middleware from the
// verified access token. It must NEVER be read from a request body or query
// string (CLAUDE.md rule 3); services get it only via SchoolID(ctx).
package tenant

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// ctxKey is unexported so no other package can overwrite our value by
// accident: context keys are compared by type and value.
type ctxKey struct{}

// ErrNoTenant is returned when an endpoint needs a school but the caller is
// a platform-level user (super_admin) or unauthenticated.
var ErrNoTenant = httpx.NewError(http.StatusForbidden, "tenant_required", "this action requires a school account")

// WithSchoolID returns a copy of ctx carrying the school ID.
func WithSchoolID(ctx context.Context, schoolID uuid.UUID) context.Context {
	return context.WithValue(ctx, ctxKey{}, schoolID)
}

// SchoolID returns the current school ID or ErrNoTenant.
func SchoolID(ctx context.Context) (uuid.UUID, error) {
	id, ok := ctx.Value(ctxKey{}).(uuid.UUID)
	if !ok || id == uuid.Nil {
		return uuid.Nil, ErrNoTenant
	}
	return id, nil
}
