package staff

import (
	"context"
	"io"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff/staffdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the staff module's public API.
type Service interface {
	ListStaff(ctx context.Context, f StaffFilter, p httpx.Page) ([]Staff, int64, error)
	GetStaff(ctx context.Context, id uuid.UUID) (Profile, error)
	CreateStaff(ctx context.Context, in StaffInput) (Staff, error)
	UpdateStaff(ctx context.Context, id uuid.UUID, in StaffInput) (Staff, error)
	DeleteStaff(ctx context.Context, id uuid.UUID) error
	CreateAccount(ctx context.Context, staffID uuid.UUID, in AccountInput) (Staff, error)

	ListAssignments(ctx context.Context, f AssignmentFilter) ([]Assignment, error)
	CreateAssignment(ctx context.Context, in AssignmentInput) (Assignment, error)
	DeleteAssignment(ctx context.Context, id uuid.UUID) error
	SetSectionAssignments(ctx context.Context, sectionID uuid.UUID, yearID *uuid.UUID, items []SectionSubjectTeacher) ([]Assignment, error)

	ListClassTeachers(ctx context.Context, yearID *uuid.UUID) ([]ClassTeacher, error)
	SetClassTeacher(ctx context.Context, sectionID, staffID uuid.UUID, yearID *uuid.UUID) (ClassTeacher, error)
	RemoveClassTeacher(ctx context.Context, sectionID uuid.UUID, yearID *uuid.UUID) error

	// MyProfile returns the logged-in user's staff record and duties.
	MyProfile(ctx context.Context) (Profile, error)
	// UpdateMyContact changes the logged-in staff member's phone, address
	// and qualification (the fields they may edit themselves).
	UpdateMyContact(ctx context.Context, in ContactInput) (Profile, error)
	SetMyPhoto(ctx context.Context, up PhotoUpload) (Staff, error)
	DeleteMyPhoto(ctx context.Context) (Staff, error)
	SetPhoto(ctx context.Context, staffID uuid.UUID, up PhotoUpload) (Staff, error)
	DeletePhoto(ctx context.Context, staffID uuid.UUID) (Staff, error)
	// OpenPhoto returns a photo's content type and bytes (self, or staff:read).
	OpenPhoto(ctx context.Context, staffID uuid.UUID) (string, io.ReadCloser, error)

	SectionScope
	// SectionInUse is used by academics before deleting a section.
	SectionInUse(ctx context.Context, sectionID uuid.UUID) (bool, error)
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	accounts  Accounts
	store     storage.Storage // nil: photo endpoints answer 503
}

// NewService builds the staff service.
func NewService(pool *pgxpool.Pool, ac Academics, accounts Accounts, opts ...Option) Service {
	s := &service{repo: newRepository(pool), academics: ac, accounts: accounts}
	for _, o := range opts {
		o(s)
	}
	return s
}

// ------------------------------------------------------------------ staff

func (s *service) ListStaff(ctx context.Context, f StaffFilter, p httpx.Page) ([]Staff, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	search := strings.TrimSpace(f.Search)
	rows, err := s.repo.q.ListStaff(ctx, staffdb.ListStaffParams{
		SchoolID: sid, StaffType: f.StaffType, Status: f.Status, Search: search, Lim: p.Limit(), Off: p.Offset(),
	})
	if err != nil {
		return nil, 0, wrap("list staff", err)
	}
	total, err := s.repo.q.CountStaff(ctx, staffdb.CountStaffParams{SchoolID: sid, StaffType: f.StaffType, Status: f.Status, Search: search})
	if err != nil {
		return nil, 0, wrap("count staff", err)
	}
	out := make([]Staff, len(rows))
	for i, r := range rows {
		out[i] = toStaff(r)
	}
	return out, total, nil
}

func (s *service) GetStaff(ctx context.Context, id uuid.UUID) (Profile, error) {
	st, err := s.getStaff(ctx, id)
	if err != nil {
		return Profile{}, err
	}
	return s.profile(ctx, st)
}

// profile adds the active year's assignments and class-teacher roles. A
// school without an active year simply shows no duties.
func (s *service) profile(ctx context.Context, st Staff) (Profile, error) {
	p := Profile{Staff: st, Assignments: []Assignment{}, ClassTeacherOf: []ClassTeacher{}}
	if _, err := s.academics.GetActiveAcademicYear(ctx); err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return p, nil
		}
		return Profile{}, err
	}
	var err error
	if p.Assignments, err = s.ListAssignments(ctx, AssignmentFilter{StaffID: &st.ID}); err != nil {
		return Profile{}, err
	}
	cts, err := s.ListClassTeachers(ctx, nil)
	if err != nil {
		return Profile{}, err
	}
	for _, ct := range cts {
		if ct.StaffID == st.ID {
			p.ClassTeacherOf = append(p.ClassTeacherOf, ct)
		}
	}
	return p, nil
}

func (s *service) getStaff(ctx context.Context, id uuid.UUID) (Staff, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Staff{}, err
	}
	r, err := s.repo.q.GetStaff(ctx, staffdb.GetStaffParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Staff{}, ErrStaffNotFound
	}
	if err != nil {
		return Staff{}, wrap("get staff", err)
	}
	return toStaff(r), nil
}

func (s *service) CreateStaff(ctx context.Context, in StaffInput) (Staff, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Staff{}, err
	}
	if err := validateStaff(in); err != nil {
		return Staff{}, err
	}
	// Linking an existing login: it must be a user of THIS school.
	if in.UserID != nil {
		if _, err := s.accounts.LoadPrincipal(ctx, *in.UserID, &sid); err != nil {
			return Staff{}, errInvalid(map[string]any{"user_id": "no active user with this id in your school"})
		}
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Staff{}, err
	}
	var r staffdb.Staff
	err = s.repo.inTxAudit(ctx, func(q *staffdb.Queries, tx pgx.Tx) error {
		var err error
		r, err = q.CreateStaff(ctx, staffdb.CreateStaffParams{
			ID: id, SchoolID: sid, UserID: in.UserID, EmployeeCode: strings.TrimSpace(in.EmployeeCode),
			FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
			StaffType: in.StaffType, Designation: strings.TrimSpace(in.Designation), Gender: in.Gender,
			Phone: strings.TrimSpace(in.Phone), Email: in.Email, DateOfBirth: in.DateOfBirth, JoiningDate: in.JoiningDate,
			Nid: strings.TrimSpace(in.NID), Qualification: in.Qualification, Address: in.Address,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "staff.create", Entity: "staff", EntityID: &id,
			After: map[string]any{"full_name": r.FullName, "employee_code": r.EmployeeCode, "staff_type": r.StaffType}})
	})
	if err != nil {
		return Staff{}, mapWriteErr("create staff", err)
	}
	return toStaff(r), nil
}

func (s *service) UpdateStaff(ctx context.Context, id uuid.UUID, in StaffInput) (Staff, error) {
	cur, err := s.getStaff(ctx, id)
	if err != nil {
		return Staff{}, err
	}
	if err := validateStaff(in); err != nil {
		return Staff{}, err
	}
	status := in.Status
	if status == "" {
		status = cur.Status
	}
	sid, _ := tenant.SchoolID(ctx)
	r, err := s.repo.q.UpdateStaff(ctx, staffdb.UpdateStaffParams{
		ID: id, SchoolID: sid, EmployeeCode: strings.TrimSpace(in.EmployeeCode),
		FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
		StaffType: in.StaffType, Designation: strings.TrimSpace(in.Designation), Gender: in.Gender,
		Phone: strings.TrimSpace(in.Phone), Email: in.Email, DateOfBirth: in.DateOfBirth, JoiningDate: in.JoiningDate,
		Nid: strings.TrimSpace(in.NID), Qualification: in.Qualification, Address: in.Address, Status: status,
	})
	if err != nil {
		return Staff{}, mapWriteErr("update staff", err)
	}
	return toStaff(r), nil
}

// DeleteStaff refuses while the person still has duties, so no section is
// silently left without its teacher.
func (s *service) DeleteStaff(ctx context.Context, id uuid.UUID) error {
	cur, err := s.getStaff(ctx, id)
	if err != nil {
		return err
	}
	sid, _ := tenant.SchoolID(ctx)
	n, err := s.repo.q.CountStaffAssignments(ctx, staffdb.CountStaffAssignmentsParams{StaffID: id, SchoolID: sid})
	if err != nil {
		return wrap("count assignments", err)
	}
	if n > 0 {
		return ErrHasAssignments
	}
	return wrap("delete staff", s.repo.inTxAudit(ctx, func(q *staffdb.Queries, tx pgx.Tx) error {
		if err := q.SoftDeleteStaff(ctx, staffdb.SoftDeleteStaffParams{ID: id, SchoolID: sid}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "staff.delete", Entity: "staff", EntityID: &id,
			Before: map[string]any{"full_name": cur.FullName, "employee_code": cur.EmployeeCode, "staff_type": cur.StaffType}})
	}))
}

// roleFor maps a staff type to the system role its login gets.
var roleFor = map[string]string{
	TypeTeacher:    "teacher",
	TypeAdmin:      "school_admin",
	TypeAccountant: "accountant",
	TypeLibrarian:  "librarian",
}

// CreateAccount creates a login (through the auth module) and links it.
// The auth module and this module own different tables, so this is two
// steps: if linking failed after the user was created, the user would exist
// unlinked — acceptable, and it can be linked later.
func (s *service) CreateAccount(ctx context.Context, staffID uuid.UUID, in AccountInput) (Staff, error) {
	st, err := s.getStaff(ctx, staffID)
	if err != nil {
		return Staff{}, err
	}
	if st.UserID != nil {
		return Staff{}, ErrAccountExists
	}
	role, ok := roleFor[st.StaffType]
	if !ok {
		return Staff{}, errInvalid(map[string]any{"staff_type": "support staff don't get a login"})
	}
	sid, _ := tenant.SchoolID(ctx)
	u, err := s.accounts.CreateUser(ctx, authmod.CreateUserInput{
		SchoolID: &sid, Email: strings.TrimSpace(in.Email), Password: in.Password,
		FullName: st.FullName, Phone: st.Phone, Roles: []string{role},
	})
	if err != nil {
		return Staff{}, err // e.g. 409 email_taken, passed through as-is
	}
	r, err := s.repo.q.SetStaffUser(ctx, staffdb.SetStaffUserParams{ID: staffID, SchoolID: sid, UserID: &u.ID})
	if err != nil {
		return Staff{}, mapWriteErr("link account", err)
	}
	return toStaff(r), nil
}

func (s *service) MyProfile(ctx context.Context) (Profile, error) {
	st, err := s.currentStaff(ctx)
	if err != nil {
		return Profile{}, err
	}
	return s.profile(ctx, st)
}

// ------------------------------------------------------------ validation

var (
	staffTypes = map[string]bool{TypeTeacher: true, TypeAdmin: true, TypeAccountant: true, TypeLibrarian: true, TypeSupport: true}
	statuses   = map[string]bool{"": true, StatusActive: true, StatusOnLeave: true, StatusResigned: true, StatusRetired: true}
	genders    = map[string]bool{"male": true, "female": true, "other": true}
)

func validateStaff(in StaffInput) error {
	d := map[string]any{}
	if strings.TrimSpace(in.EmployeeCode) == "" {
		d["employee_code"] = "is required"
	}
	if strings.TrimSpace(in.FullName) == "" {
		d["full_name"] = "is required"
	}
	if !staffTypes[in.StaffType] {
		d["staff_type"] = "must be one of: teacher admin accountant librarian support"
	}
	if !genders[in.Gender] {
		d["gender"] = "must be one of: male female other"
	}
	if !statuses[in.Status] {
		d["status"] = "must be one of: active on_leave resigned retired"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

func mapWriteErr(op string, err error) error {
	switch pgConstraint(err) {
	case "uq_staff_code":
		return ErrCodeUsed
	case "uq_staff_user":
		return ErrUserLinked
	case "uq_tsa_section_subject":
		return httpx.NewError(409, "subject_already_assigned", "this subject already has a teacher in the section")
	}
	return wrap(op, err)
}

func toStaff(r staffdb.Staff) Staff {
	return Staff{
		ID: r.ID, UserID: r.UserID, EmployeeCode: r.EmployeeCode, FullName: r.FullName, FullNameBn: r.FullNameBn,
		StaffType: r.StaffType, Designation: r.Designation, Gender: r.Gender, Phone: r.Phone, Email: r.Email,
		DateOfBirth: r.DateOfBirth, JoiningDate: r.JoiningDate, NID: r.Nid, Qualification: r.Qualification,
		Address: r.Address, Status: r.Status, PhotoKey: r.PhotoKey, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}
