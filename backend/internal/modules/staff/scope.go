package staff

import (
	"context"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff/staffdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// SectionScope tells other modules which sections the current user may work
// with. This is how "a teacher can only access assigned sections/subjects"
// is enforced in services (not just hidden in the UI).
//
// Rules:
//   - no principal in ctx (seed, background jobs)  -> all sections
//   - principal has "sections:all" (admins, accountants, librarians) -> all
//   - otherwise -> sections where the user's staff record teaches a subject
//     or is class teacher, in the ACTIVE academic year
type SectionScope interface {
	// AllowedSections returns all=true, or the exact list of section IDs.
	AllowedSections(ctx context.Context) (all bool, sectionIDs []uuid.UUID, err error)
	// CanTeachSubject reports whether the user may handle subject work (e.g.
	// marks entry) for this section and subject.
	CanTeachSubject(ctx context.Context, sectionID, subjectID uuid.UUID) (bool, error)
}

func (s *service) AllowedSections(ctx context.Context) (bool, []uuid.UUID, error) {
	p := auth.FromContext(ctx)
	if p == nil || p.Has(PermAllSections) {
		return true, nil, nil
	}
	st, err := s.currentStaff(ctx)
	if err != nil {
		if httpx.AsAppError(err).Code == ErrNotStaff.Code {
			return false, []uuid.UUID{}, nil // a user without a staff record sees nothing
		}
		return false, nil, err
	}
	y, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return false, []uuid.UUID{}, nil
		}
		return false, nil, err
	}
	sid, _ := tenant.SchoolID(ctx)
	ids, err := s.repo.q.ListStaffSectionIDs(ctx, staffdb.ListStaffSectionIDsParams{StaffID: st.ID, AcademicYearID: y.ID, SchoolID: sid})
	if err != nil {
		return false, nil, wrap("list staff sections", err)
	}
	return false, ids, nil
}

func (s *service) CanTeachSubject(ctx context.Context, sectionID, subjectID uuid.UUID) (bool, error) {
	p := auth.FromContext(ctx)
	if p == nil || p.Has(PermAllSections) {
		return true, nil
	}
	st, err := s.currentStaff(ctx)
	if err != nil {
		if httpx.AsAppError(err).Code == ErrNotStaff.Code {
			return false, nil
		}
		return false, err
	}
	list, err := s.ListAssignments(ctx, AssignmentFilter{StaffID: &st.ID, SectionID: &sectionID})
	if err != nil {
		if httpx.AsAppError(err).Status == 404 { // no active year
			return false, nil
		}
		return false, err
	}
	for _, a := range list {
		if a.SubjectID == subjectID {
			return true, nil
		}
	}
	return false, nil
}

// currentStaff finds the staff record linked to the logged-in user.
func (s *service) currentStaff(ctx context.Context) (Staff, error) {
	p := auth.FromContext(ctx)
	if p == nil {
		return Staff{}, httpx.ErrUnauthorized
	}
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Staff{}, err
	}
	r, err := s.repo.q.GetStaffByUser(ctx, staffdb.GetStaffByUserParams{UserID: &p.UserID, SchoolID: sid})
	if isNotFound(err) {
		return Staff{}, ErrNotStaff
	}
	if err != nil {
		return Staff{}, wrap("get staff by user", err)
	}
	return toStaff(r), nil
}
