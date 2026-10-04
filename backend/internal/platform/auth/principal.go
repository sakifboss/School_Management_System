package auth

import (
	"context"
	"slices"

	"github.com/google/uuid"
)

// Principal is the authenticated caller of the current request.
type Principal struct {
	UserID      uuid.UUID
	SchoolID    *uuid.UUID // nil for platform users
	Roles       []string
	Permissions []string // sorted
}

// Has reports whether the principal holds the permission.
func (p *Principal) Has(permission string) bool {
	// Permissions are sorted, so binary search is O(log n).
	_, found := slices.BinarySearch(p.Permissions, permission)
	return found
}

// HasRole reports whether the principal has the named role.
func (p *Principal) HasRole(role string) bool { return slices.Contains(p.Roles, role) }

type principalKey struct{}

// WithPrincipal stores p in ctx.
func WithPrincipal(ctx context.Context, p *Principal) context.Context {
	return context.WithValue(ctx, principalKey{}, p)
}

// FromContext returns the principal, or nil for anonymous requests.
func FromContext(ctx context.Context) *Principal {
	p, _ := ctx.Value(principalKey{}).(*Principal)
	return p
}
