package studentportal

import (
	"context"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// SectionScope is the "which sections does the caller work with" rule the
// students, attendance and notices modules ask (the staff module answers
// it for staff).
type SectionScope interface {
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
}

// Scope extends the staff scope to students: a logged-in student is in
// exactly one section, their own enrollment's in the active year. So the
// notice board shows their class and section notices, and the student's
// own enrollment passes the section checks other modules make.
//
// Students is a function, not a value, because the students service is
// built after the scope it uses (app.go resolves it at call time).
type Scope struct {
	Staff    SectionScope
	Students func() interface {
		MyEnrollment(ctx context.Context) (students.Enrollment, error)
	}
}

func (s Scope) AllowedSections(ctx context.Context) (bool, []uuid.UUID, error) {
	p := auth.FromContext(ctx)
	if p != nil && p.Has(PermStudent) && !p.Has("sections:all") {
		e, err := s.Students().MyEnrollment(ctx)
		if err != nil {
			if httpx.AsAppError(err).Status == 404 { // not linked, or not enrolled this year
				return false, []uuid.UUID{}, nil
			}
			return false, nil, err
		}
		return false, []uuid.UUID{e.SectionID}, nil
	}
	return s.Staff.AllowedSections(ctx)
}
