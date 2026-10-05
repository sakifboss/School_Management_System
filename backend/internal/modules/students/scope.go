package students

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// SectionScope limits which sections the current user may see. The staff
// module implements it (teachers see only their assigned sections). It is
// declared here, on the consumer side, so this module doesn't import staff.
type SectionScope interface {
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
}

// allSections is the default scope: no restriction.
type allSections struct{}

func (allSections) AllowedSections(context.Context) (bool, []uuid.UUID, error) { return true, nil, nil }

// Option configures the service.
type Option func(*service)

// WithSectionScope restricts reads to the sections the scope allows.
func WithSectionScope(sc SectionScope) Option { return func(s *service) { s.scope = sc } }

var (
	errSectionNotAssigned = httpx.NewError(http.StatusForbidden, "section_not_assigned", "you are not assigned to this section")
	errNeedsAllSections   = httpx.NewError(http.StatusForbidden, httpx.CodeForbidden, "you can only see guardians through your own students")
)

// scopeSet returns all=true or the set of allowed section IDs.
func (s *service) scopeSet(ctx context.Context) (bool, map[uuid.UUID]bool, error) {
	all, ids, err := s.scope.AllowedSections(ctx)
	if err != nil || all {
		return all, nil, err
	}
	set := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		set[id] = true
	}
	return false, set, nil
}
