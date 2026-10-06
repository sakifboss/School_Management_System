package exams

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/examsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module.
type Academics interface {
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	GetSection(ctx context.Context, id uuid.UUID) (academics.Section, error)
	ListClassSubjects(ctx context.Context, classID uuid.UUID) ([]academics.ClassSubject, error)
	ListSubjects(ctx context.Context, search string, p httpx.Page) ([]academics.Subject, int64, error)
}

// Students is what this module needs from the students module.
type Students interface {
	ListRoster(ctx context.Context, sectionID, academicYearID uuid.UUID) ([]students.RosterEntry, error)
	GetEnrollment(ctx context.Context, id uuid.UUID) (students.Enrollment, error)
}

// Scope restricts teachers to their sections and subjects (staff module).
type Scope interface {
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
	CanTeachSubject(ctx context.Context, sectionID, subjectID uuid.UUID) (bool, error)
}

var (
	ErrExamNotFound        = httpx.NewError(http.StatusNotFound, "exam_not_found", "exam not found")
	ErrExamSubjectNotFound = httpx.NewError(http.StatusNotFound, "exam_subject_not_found", "this subject is not part of the exam")
	ErrResultNotFound      = httpx.NewError(http.StatusNotFound, "result_not_found", "no published result for this student in this exam")
	ErrExamLocked          = httpx.NewError(http.StatusConflict, "exam_locked", "results are published; marks are locked until the exam is unlocked")
	ErrNotPublished        = httpx.NewError(http.StatusConflict, "exam_not_published", "results are not published yet")
	ErrAlreadyPublished    = httpx.NewError(http.StatusConflict, "exam_already_published", "results are already published")
	ErrExamHasMarks        = httpx.NewError(http.StatusConflict, "exam_has_marks", "marks have been entered; this can no longer be changed")
	ErrSubjectNotAssigned  = httpx.NewError(http.StatusForbidden, "subject_not_assigned", "you are not assigned to teach this subject in this section")
	ErrSectionNotAssigned  = httpx.NewError(http.StatusForbidden, "section_not_assigned", "you are not assigned to this section")
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type repository struct {
	pool *pgxpool.Pool
	q    *examsdb.Queries
}

func (r *repository) inTx(ctx context.Context, fn func(q *examsdb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func pgConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.ConstraintName
	}
	return ""
}

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}

func ptrInt(v *int16) *int {
	if v == nil {
		return nil
	}
	i := int(*v)
	return &i
}

func ptrInt16(v *int) *int16 {
	if v == nil {
		return nil
	}
	i := int16(*v)
	return &i
}
