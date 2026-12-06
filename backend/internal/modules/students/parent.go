package students

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Parents panel P1: guardian logins and "which children are mine". Unlike
// the student panel, a parent does pass a child's id (they may have
// several), so every lookup here first checks that the child is linked to
// the logged-in guardian in student_guardians. A child that isn't theirs
// gets 404 student_not_found, exactly like a student that doesn't exist.

// RoleGuardian is the system role a guardian login gets.
const RoleGuardian = "guardian"

var (
	// ErrNotGuardian: the login is not linked to a guardian record.
	ErrNotGuardian = httpx.NewError(http.StatusNotFound, "not_guardian", "your login is not linked to a guardian record")
	// ErrGuardianAccountExists: the guardian already has a login.
	ErrGuardianAccountExists = httpx.NewError(http.StatusConflict, "account_exists", "this guardian already has a login")
)

// Child is a student as their guardian sees them in the Parents panel.
type Child struct {
	Student
	Relation  string
	IsPrimary bool
	// Enrollment is the active year's enrollment (nil: not enrolled this year).
	Enrollment *Enrollment
}

// CreateGuardianAccount gives a guardian a login with the "guardian" role,
// once. The login's phone is the guardian's phone.
func (s *service) CreateGuardianAccount(ctx context.Context, guardianID uuid.UUID, in AccountInput) (Guardian, error) {
	if s.accounts == nil {
		return Guardian{}, errors.New("students: no accounts service configured")
	}
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Guardian{}, err
	}
	r, err := s.repo.q.GetGuardian(ctx, studentsdb.GetGuardianParams{ID: guardianID, SchoolID: sid})
	if isNotFound(err) {
		return Guardian{}, ErrGuardianNotFound
	}
	if err != nil {
		return Guardian{}, wrap("get guardian", err)
	}
	cur := toGuardian(r)
	if cur.UserID != nil {
		return Guardian{}, ErrGuardianAccountExists
	}
	u, err := s.accounts.CreateUser(ctx, authmod.CreateUserInput{
		SchoolID: &sid, Email: strings.TrimSpace(in.Email), Password: in.Password,
		FullName: cur.FullName, Phone: cur.Phone, Roles: []string{RoleGuardian},
	})
	if err != nil {
		return Guardian{}, err // e.g. 409 email_taken or 422, passed through as-is
	}
	var out Guardian
	err = s.repo.inTxAudit(ctx, func(q *studentsdb.Queries, tx pgx.Tx) error {
		r, err := q.SetGuardianUser(ctx, studentsdb.SetGuardianUserParams{ID: guardianID, SchoolID: sid, UserID: &u.ID})
		if err != nil {
			if isNotFound(err) {
				return ErrGuardianNotFound
			}
			return wrap("link guardian account", err)
		}
		out = toGuardian(r)
		return audit.Record(ctx, tx, audit.Entry{Action: "guardian.account_create", Entity: "guardian", EntityID: &guardianID,
			After: map[string]any{"full_name": cur.FullName, "email": u.Email, "role": RoleGuardian}})
	})
	return out, err
}

// CurrentGuardian is the guardian record linked to the logged-in user.
func (s *service) CurrentGuardian(ctx context.Context) (Guardian, error) {
	p := auth.FromContext(ctx)
	if p == nil {
		return Guardian{}, httpx.ErrUnauthorized
	}
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Guardian{}, err
	}
	r, err := s.repo.q.GetGuardianByUser(ctx, studentsdb.GetGuardianByUserParams{UserID: &p.UserID, SchoolID: sid})
	if isNotFound(err) {
		return Guardian{}, ErrNotGuardian
	}
	if err != nil {
		return Guardian{}, wrap("get guardian by user", err)
	}
	return toGuardian(r), nil
}

// MyChildren lists the logged-in guardian's linked children (by name) with
// their active-year enrollment.
func (s *service) MyChildren(ctx context.Context) ([]Child, error) {
	g, err := s.CurrentGuardian(ctx)
	if err != nil {
		return nil, err
	}
	sid, _ := tenant.SchoolID(ctx)
	rows, err := s.repo.q.ListGuardianStudents(ctx, studentsdb.ListGuardianStudentsParams{GuardianID: g.ID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list guardian students", err)
	}
	out := make([]Child, 0, len(rows))
	for _, r := range rows {
		st, err := s.getStudent(ctx, r.ID)
		if err != nil {
			return nil, err
		}
		c := Child{Student: st, Relation: r.Relation, IsPrimary: r.IsPrimary}
		e, err := s.enrollmentOf(ctx, r.ID)
		switch {
		case err == nil:
			c.Enrollment = &e
		case !errors.Is(err, ErrNotEnrolled):
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

// myChild loads a student only if they are linked to the logged-in guardian.
func (s *service) myChild(ctx context.Context, studentID uuid.UUID) (Student, error) {
	g, err := s.CurrentGuardian(ctx)
	if err != nil {
		return Student{}, err
	}
	sid, _ := tenant.SchoolID(ctx)
	ok, err := s.repo.q.IsGuardianOf(ctx, studentsdb.IsGuardianOfParams{GuardianID: g.ID, StudentID: studentID, SchoolID: sid})
	if err != nil {
		return Student{}, wrap("check guardian link", err)
	}
	if !ok {
		return Student{}, ErrStudentNotFound // not theirs: same answer as "doesn't exist"
	}
	return s.getStudent(ctx, studentID)
}

// ChildProfile is a linked child's record, guardians and enrollments
// (no office documents).
func (s *service) ChildProfile(ctx context.Context, studentID uuid.UUID) (Profile, error) {
	st, err := s.myChild(ctx, studentID)
	if err != nil {
		return Profile{}, err
	}
	return s.profileOf(ctx, st)
}

// ChildEnrollment is a linked child's active-year enrollment (404
// not_enrolled without one).
func (s *service) ChildEnrollment(ctx context.Context, studentID uuid.UUID) (Enrollment, error) {
	if _, err := s.myChild(ctx, studentID); err != nil {
		return Enrollment{}, err
	}
	return s.enrollmentOf(ctx, studentID)
}

// ownOrChild is the photo rule for callers without students:read: the
// student themself, or a guardian of theirs. Anyone else gets 404.
func (s *service) ownOrChild(ctx context.Context, studentID uuid.UUID) (Student, error) {
	if me, err := s.CurrentStudent(ctx); err == nil && me.ID == studentID {
		return me, nil
	}
	if st, err := s.myChild(ctx, studentID); err == nil {
		return st, nil
	}
	return Student{}, ErrStudentNotFound
}
