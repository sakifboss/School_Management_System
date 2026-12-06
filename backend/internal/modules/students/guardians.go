package students

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

func (s *service) ListGuardians(ctx context.Context, search string, p httpx.Page) ([]Guardian, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	if all, _, err := s.scopeSet(ctx); err != nil {
		return nil, 0, err
	} else if !all {
		return nil, 0, errNeedsAllSections
	}
	search = strings.TrimSpace(search)
	rows, err := s.repo.q.ListGuardians(ctx, studentsdb.ListGuardiansParams{SchoolID: sid, Search: search, Lim: p.Limit(), Off: p.Offset()})
	if err != nil {
		return nil, 0, wrap("list guardians", err)
	}
	total, err := s.repo.q.CountGuardians(ctx, studentsdb.CountGuardiansParams{SchoolID: sid, Search: search})
	if err != nil {
		return nil, 0, wrap("count guardians", err)
	}
	out := make([]Guardian, len(rows))
	for i, r := range rows {
		out[i] = toGuardian(r)
	}
	return out, total, nil
}

func (s *service) GetGuardian(ctx context.Context, id uuid.UUID) (Guardian, []LinkedStudent, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Guardian{}, nil, err
	}
	if all, _, err := s.scopeSet(ctx); err != nil {
		return Guardian{}, nil, err
	} else if !all {
		return Guardian{}, nil, errNeedsAllSections
	}
	g, err := s.repo.q.GetGuardian(ctx, studentsdb.GetGuardianParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Guardian{}, nil, ErrGuardianNotFound
	}
	if err != nil {
		return Guardian{}, nil, wrap("get guardian", err)
	}
	rows, err := s.repo.q.ListGuardianStudents(ctx, studentsdb.ListGuardianStudentsParams{GuardianID: id, SchoolID: sid})
	if err != nil {
		return Guardian{}, nil, wrap("list guardian students", err)
	}
	children := make([]LinkedStudent, len(rows))
	for i, r := range rows {
		children[i] = LinkedStudent{ID: r.ID, StudentCode: r.StudentCode, FullName: r.FullName, FullNameBn: r.FullNameBn, Relation: r.Relation, IsPrimary: r.IsPrimary}
	}
	return toGuardian(g), children, nil
}

func (s *service) UpdateGuardian(ctx context.Context, id uuid.UUID, in GuardianInput) (Guardian, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Guardian{}, err
	}
	if d := validateGuardianInput(in, ""); len(d) > 0 {
		return Guardian{}, errInvalid(d)
	}
	g, err := s.repo.q.UpdateGuardian(ctx, studentsdb.UpdateGuardianParams{
		ID: id, SchoolID: sid, FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
		Phone: NormalizePhone(in.Phone), Email: in.Email, Occupation: in.Occupation, Nid: in.NID, Address: in.Address,
	})
	if isNotFound(err) {
		return Guardian{}, ErrGuardianNotFound
	}
	if pgConstraint(err) == "uq_guardians_phone" {
		other, _ := s.repo.q.GetGuardianByPhone(ctx, studentsdb.GetGuardianByPhoneParams{Phone: NormalizePhone(in.Phone), SchoolID: sid})
		return Guardian{}, errGuardianPhoneTaken("phone", other.ID.String())
	}
	if err != nil {
		return Guardian{}, wrap("update guardian", err)
	}
	return toGuardian(g), nil
}

// LinkGuardian attaches an existing or new guardian to a student.
func (s *service) LinkGuardian(ctx context.Context, studentID uuid.UUID, link GuardianLink) ([]LinkedGuardian, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	if err := validateGuardianLinks([]GuardianLink{link}); err != nil {
		return nil, err
	}
	var out []LinkedGuardian
	err = s.repo.inTx(ctx, func(q *studentsdb.Queries) error {
		if err := s.ensureStudent(ctx, q, sid, studentID); err != nil {
			return err
		}
		// Error fields use the "guardians[0]." prefix for consistency with
		// validateGuardianLinks above.
		if err := s.linkGuardian(ctx, q, sid, studentID, link, "guardians[0]."); err != nil {
			return err
		}
		out, err = s.listLinkedGuardians(ctx, q, sid, studentID)
		return err
	})
	return out, err
}

// UnlinkGuardian removes a guardian from a student. The last guardian can't
// be removed; if the primary is removed, another guardian becomes primary.
func (s *service) UnlinkGuardian(ctx context.Context, studentID, guardianID uuid.UUID) ([]LinkedGuardian, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	var out []LinkedGuardian
	err = s.repo.inTx(ctx, func(q *studentsdb.Queries) error {
		if err := s.ensureStudent(ctx, q, sid, studentID); err != nil {
			return err
		}
		current, err := s.listLinkedGuardians(ctx, q, sid, studentID)
		if err != nil {
			return err
		}
		var removed *LinkedGuardian
		for i := range current {
			if current[i].ID == guardianID {
				removed = &current[i]
			}
		}
		if removed == nil {
			return ErrGuardianNotFound
		}
		if len(current) == 1 {
			return ErrLastGuardian
		}
		if _, err := q.UnlinkGuardian(ctx, studentsdb.UnlinkGuardianParams{StudentID: studentID, GuardianID: guardianID, SchoolID: sid}); err != nil {
			return wrap("unlink guardian", err)
		}
		if removed.IsPrimary {
			for _, g := range current {
				if g.ID != guardianID {
					if _, err := q.SetPrimaryGuardian(ctx, studentsdb.SetPrimaryGuardianParams{StudentID: studentID, GuardianID: g.ID, SchoolID: sid}); err != nil {
						return wrap("set primary", err)
					}
					break
				}
			}
		}
		out, err = s.listLinkedGuardians(ctx, q, sid, studentID)
		return err
	})
	return out, err
}

// SetPrimaryGuardian makes guardianID the student's primary contact.
func (s *service) SetPrimaryGuardian(ctx context.Context, studentID, guardianID uuid.UUID) ([]LinkedGuardian, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	var out []LinkedGuardian
	err = s.repo.inTx(ctx, func(q *studentsdb.Queries) error {
		if err := s.ensureStudent(ctx, q, sid, studentID); err != nil {
			return err
		}
		// Clear first: the partial unique index allows only one primary.
		if err := q.ClearPrimaryGuardian(ctx, studentsdb.ClearPrimaryGuardianParams{StudentID: studentID, SchoolID: sid}); err != nil {
			return wrap("clear primary", err)
		}
		n, err := q.SetPrimaryGuardian(ctx, studentsdb.SetPrimaryGuardianParams{StudentID: studentID, GuardianID: guardianID, SchoolID: sid})
		if err != nil {
			return wrap("set primary", err)
		}
		if n == 0 {
			return ErrGuardianNotFound // rolls back the clear
		}
		out, err = s.listLinkedGuardians(ctx, q, sid, studentID)
		return err
	})
	return out, err
}

// linkGuardian runs inside a transaction. prefix is used for error fields.
func (s *service) linkGuardian(ctx context.Context, q *studentsdb.Queries, sid, studentID uuid.UUID, link GuardianLink, prefix string) error {
	var guardianID uuid.UUID
	if link.GuardianID != nil {
		g, err := q.GetGuardian(ctx, studentsdb.GetGuardianParams{ID: *link.GuardianID, SchoolID: sid})
		if isNotFound(err) {
			return errInvalid(map[string]any{prefix + "guardian_id": "guardian not found"})
		}
		if err != nil {
			return wrap("get guardian", err)
		}
		guardianID = g.ID
	} else {
		g, err := s.createGuardian(ctx, q, sid, *link.New, prefix)
		if err != nil {
			return err
		}
		guardianID = g.ID
	}

	n, err := q.CountStudentGuardians(ctx, studentsdb.CountStudentGuardiansParams{StudentID: studentID, SchoolID: sid})
	if err != nil {
		return wrap("count guardians", err)
	}
	// The first guardian is always primary, so every student has one.
	primary := link.IsPrimary || n == 0
	if primary {
		if err := q.ClearPrimaryGuardian(ctx, studentsdb.ClearPrimaryGuardianParams{StudentID: studentID, SchoolID: sid}); err != nil {
			return wrap("clear primary", err)
		}
	}
	err = q.LinkGuardian(ctx, studentsdb.LinkGuardianParams{
		StudentID: studentID, GuardianID: guardianID, SchoolID: sid, Relation: link.Relation, IsPrimary: primary,
	})
	if pgConstraint(err) == "student_guardians_pkey" {
		return ErrAlreadyLinked
	}
	return wrap("link guardian", err)
}

// createGuardian refuses duplicates by phone and points at the existing
// guardian so the client can link it instead (siblings share guardians).
func (s *service) createGuardian(ctx context.Context, q *studentsdb.Queries, sid uuid.UUID, in GuardianInput, prefix string) (studentsdb.Guardian, error) {
	phone := NormalizePhone(in.Phone)
	if existing, err := q.GetGuardianByPhone(ctx, studentsdb.GetGuardianByPhoneParams{Phone: phone, SchoolID: sid}); err == nil {
		return studentsdb.Guardian{}, errGuardianPhoneTaken(prefix+"phone", existing.ID.String())
	} else if !isNotFound(err) {
		return studentsdb.Guardian{}, wrap("find guardian by phone", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return studentsdb.Guardian{}, err
	}
	g, err := q.CreateGuardian(ctx, studentsdb.CreateGuardianParams{
		ID: id, SchoolID: sid, FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
		Phone: phone, Email: in.Email, Occupation: in.Occupation, Nid: in.NID, Address: in.Address,
	})
	if err != nil {
		return studentsdb.Guardian{}, wrap("create guardian", err)
	}
	return g, nil
}

func (s *service) listLinkedGuardians(ctx context.Context, q *studentsdb.Queries, sid, studentID uuid.UUID) ([]LinkedGuardian, error) {
	rows, err := q.ListStudentGuardians(ctx, studentsdb.ListStudentGuardiansParams{StudentID: studentID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list student guardians", err)
	}
	out := make([]LinkedGuardian, len(rows))
	for i, r := range rows {
		out[i] = LinkedGuardian{
			Guardian: Guardian{
				ID: r.ID, FullName: r.FullName, FullNameBn: r.FullNameBn, Phone: r.Phone, Email: r.Email,
				Occupation: r.Occupation, NID: r.Nid, Address: r.Address, UserID: r.UserID, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
			},
			Relation:  r.Relation,
			IsPrimary: r.IsPrimary,
		}
	}
	return out, nil
}

func (s *service) ensureStudent(ctx context.Context, q *studentsdb.Queries, sid, id uuid.UUID) error {
	_, err := q.GetStudent(ctx, studentsdb.GetStudentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return ErrStudentNotFound
	}
	return wrap("get student", err)
}
