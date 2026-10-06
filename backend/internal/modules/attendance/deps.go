package attendance

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance/attendancedb"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module.
type Academics interface {
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	GetSection(ctx context.Context, id uuid.UUID) (academics.Section, error)
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
}

// Students is what this module needs from the students module.
type Students interface {
	ListRoster(ctx context.Context, sectionID, academicYearID uuid.UUID) ([]students.RosterEntry, error)
	GetEnrollment(ctx context.Context, id uuid.UUID) (students.Enrollment, error)
}

// Scope limits teachers to their own sections (implemented by staff).
type Scope interface {
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
}

var (
	ErrSectionNotAssigned = httpx.NewError(http.StatusForbidden, "section_not_assigned", "you are not assigned to this section")
	ErrPastEditForbidden  = httpx.NewError(http.StatusForbidden, "past_edit_forbidden", "only an admin can change attendance of a past day")
	ErrFutureDate         = httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
				WithDetails(map[string]any{"date": "cannot be in the future"})
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type repository struct {
	pool *pgxpool.Pool
	q    *attendancedb.Queries
}

// inTx gives fn the typed queries and the raw tx (for audit.Record).
func (r *repository) inTx(ctx context.Context, fn func(q *attendancedb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
