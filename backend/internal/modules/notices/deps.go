package notices

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices/noticesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module (class and
// section names, and the class of a section).
type Academics interface {
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	GetSection(ctx context.Context, id uuid.UUID) (academics.Section, error)
}

// SectionScope tells which sections the caller works with (the staff
// module implements it). all=true for users with sections:all.
type SectionScope interface {
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
}

var (
	ErrNoticeNotFound     = httpx.NewError(http.StatusNotFound, "notice_not_found", "notice not found")
	ErrAttachmentNotFound = httpx.NewError(http.StatusNotFound, "attachment_not_found", "attachment not found")
	ErrTooManyAttachments = httpx.NewError(http.StatusConflict, "too_many_attachments", fmt.Sprintf("a notice can have at most %d attachments", MaxAttachments))
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type repository struct {
	pool *pgxpool.Pool
	q    *noticesdb.Queries
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
