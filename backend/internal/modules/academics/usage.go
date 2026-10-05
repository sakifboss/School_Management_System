package academics

import (
	"context"

	"github.com/google/uuid"
)

// UsageChecker tells academics whether other modules still reference a row,
// so it can refuse deletes without querying their tables (CLAUDE.md rule 1).
// The students module implements it; main.go wires them together.
type UsageChecker interface {
	SectionInUse(ctx context.Context, sectionID uuid.UUID) (bool, error)
	AcademicYearInUse(ctx context.Context, yearID uuid.UUID) (bool, error)
}

// UsageFuncs adapts plain functions to UsageChecker. main.go uses it with
// closures because the students service is created after this one.
type UsageFuncs struct {
	Section func(ctx context.Context, sectionID uuid.UUID) (bool, error)
	Year    func(ctx context.Context, yearID uuid.UUID) (bool, error)
}

func (u UsageFuncs) SectionInUse(ctx context.Context, id uuid.UUID) (bool, error) {
	if u.Section == nil {
		return false, nil
	}
	return u.Section(ctx, id)
}

func (u UsageFuncs) AcademicYearInUse(ctx context.Context, id uuid.UUID) (bool, error) {
	if u.Year == nil {
		return false, nil
	}
	return u.Year(ctx, id)
}

// Option configures the service.
type Option func(*service)

// WithUsageChecker blocks deleting sections/years that are still in use.
func WithUsageChecker(c UsageChecker) Option {
	return func(s *service) { s.usage = c }
}
