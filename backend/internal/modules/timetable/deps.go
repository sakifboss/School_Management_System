package timetable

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
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable/timetabledb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module: the active
// year, classes with their sections, subjects and each class's subjects.
// (Small interfaces keep modules apart: rule 1.)
type Academics interface {
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
	GetSection(ctx context.Context, id uuid.UUID) (academics.Section, error)
	ListSubjects(ctx context.Context, search string, p httpx.Page) ([]academics.Subject, int64, error)
	ListClassSubjects(ctx context.Context, classID uuid.UUID) ([]academics.ClassSubject, error)
}

// Staff is what this module needs from the staff module: names and whether
// someone can teach.
type Staff interface {
	ListStaff(ctx context.Context, f staff.StaffFilter, p httpx.Page) ([]staff.Staff, int64, error)
	GetStaff(ctx context.Context, id uuid.UUID) (staff.Profile, error)
}

// PDFRenderer turns HTML into a PDF (headless Chrome). nil disables the PDF.
type PDFRenderer interface {
	RenderPDF(ctx context.Context, html string) ([]byte, error)
}

// SchoolInfo is the header of the PDF.
type SchoolInfo struct{ Name, Address, Phone string }

// SchoolsFunc returns the caller's school (an adapter over the auth module).
type SchoolsFunc func(ctx context.Context) (SchoolInfo, error)

var (
	ErrPeriodNotFound = httpx.NewError(http.StatusNotFound, "period_not_found", "period not found")
	ErrRoomNotFound   = httpx.NewError(http.StatusNotFound, "room_not_found", "room not found")
	ErrEntryNotFound  = httpx.NewError(http.StatusNotFound, "timetable_entry_not_found", "class not found in the routine")
	ErrPeriodInUse    = httpx.NewError(http.StatusConflict, "period_in_use", "classes are set in this period; move or remove them first")
	ErrRoomInUse      = httpx.NewError(http.StatusConflict, "room_in_use", "classes use this room; move or remove them first")
	ErrPDFUnavailable = httpx.NewError(http.StatusServiceUnavailable, "pdf_unavailable", "PDF rendering is not configured")
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

func errDuplicate(field string) error {
	return httpx.NewError(http.StatusConflict, "duplicate", "this name is already used").WithDetails(map[string]any{field: "is already used"})
}

type repository struct {
	pool *pgxpool.Pool
	q    *timetabledb.Queries
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// isUniqueViolation reports a duplicate key (SQLSTATE 23505). errors.As
// unwraps until it finds a *pgconn.PgError.
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
