package studentportal

import (
	"context"
	"slices"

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

// ScopeStudents is what Scope needs from the students service.
type ScopeStudents interface {
	MyEnrollment(ctx context.Context) (students.Enrollment, error)
	MyChildren(ctx context.Context) ([]students.Child, error)
}

// Scope extends the staff scope to the portals:
//   - a logged-in student is in exactly one section, their own enrollment's
//     in the active year;
//   - a logged-in guardian (Parents panel) sees the sections of their linked
//     children who are enrolled this year.
//
// So the notice board shows a student or parent the notices of their
// class/section, and the enrollments they may see pass the section checks
// other modules make (attendance.StudentAttendance, students.GetEnrollment).
//
// Students is a function, not a value, because the students service is
// built after the scope it uses (app.go resolves it at call time).
type Scope struct {
	Staff    SectionScope
	Students func() ScopeStudents
}

func (s Scope) AllowedSections(ctx context.Context) (bool, []uuid.UUID, error) {
	p := auth.FromContext(ctx)
	if p == nil || p.Has("sections:all") {
		return s.Staff.AllowedSections(ctx)
	}
	switch {
	case p.Has(PermStudent):
		e, err := s.Students().MyEnrollment(ctx)
		if err != nil {
			if notFound(err) { // not linked, or not enrolled this year
				return false, []uuid.UUID{}, nil
			}
			return false, nil, err
		}
		return false, []uuid.UUID{e.SectionID}, nil
	case p.Has(PermGuardian):
		kids, err := s.Students().MyChildren(ctx)
		if err != nil {
			if notFound(err) { // the login has no guardian record
				return false, []uuid.UUID{}, nil
			}
			return false, nil, err
		}
		ids := []uuid.UUID{}
		for _, k := range kids {
			if k.Enrollment != nil && !slices.Contains(ids, k.Enrollment.SectionID) {
				ids = append(ids, k.Enrollment.SectionID)
			}
		}
		return false, ids, nil
	}
	return s.Staff.AllowedSections(ctx)
}

func notFound(err error) bool { return httpx.AsAppError(err).Status == 404 }
