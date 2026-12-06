package students

import (
	"context"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the students module's public API. Every method works inside
// the caller's school, taken from ctx.
type Service interface {
	Admit(ctx context.Context, in AdmissionInput) (Profile, error)
	ListStudents(ctx context.Context, f ListFilter, p httpx.Page) ([]ListItem, int64, error)
	GetStudent(ctx context.Context, id uuid.UUID) (Profile, error)
	UpdateStudent(ctx context.Context, id uuid.UUID, in StudentInput) (Student, error)
	DeleteStudent(ctx context.Context, id uuid.UUID) error

	ListGuardians(ctx context.Context, search string, p httpx.Page) ([]Guardian, int64, error)
	GetGuardian(ctx context.Context, id uuid.UUID) (Guardian, []LinkedStudent, error)
	UpdateGuardian(ctx context.Context, id uuid.UUID, in GuardianInput) (Guardian, error)
	LinkGuardian(ctx context.Context, studentID uuid.UUID, link GuardianLink) ([]LinkedGuardian, error)
	UnlinkGuardian(ctx context.Context, studentID, guardianID uuid.UUID) ([]LinkedGuardian, error)
	SetPrimaryGuardian(ctx context.Context, studentID, guardianID uuid.UUID) ([]LinkedGuardian, error)

	GetEnrollment(ctx context.Context, id uuid.UUID) (Enrollment, error)
	UpdatePlacement(ctx context.Context, enrollmentID, sectionID uuid.UUID, roll int) (Enrollment, error)
	Promote(ctx context.Context, in PromotionInput) ([]Enrollment, error)
	// ListRoster returns a section's active enrollments in roll order. It does
	// NOT apply the section scope: callers (attendance, marks) check access
	// themselves before using it.
	ListRoster(ctx context.Context, sectionID, academicYearID uuid.UUID) ([]RosterEntry, error)
	// DescribeEnrollments returns student and class details for enrollment
	// IDs (any status). Like ListRoster it applies no section scope.
	DescribeEnrollments(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]EnrollmentInfo, error)

	ImportStudents(ctx context.Context, r io.Reader, opts ImportOptions) (ImportResult, error)

	UploadDocument(ctx context.Context, studentID uuid.UUID, up DocumentUpload) (Document, error)
	OpenDocument(ctx context.Context, studentID, docID uuid.UUID) (Document, io.ReadCloser, error)
	DeleteDocument(ctx context.Context, studentID, docID uuid.UUID) error

	// Student panel S1 (self.go). CreateAccount gives a student a login;
	// the "My" methods find the student from the login, never from an id.
	CreateAccount(ctx context.Context, studentID uuid.UUID, in AccountInput) (Student, error)
	CurrentStudent(ctx context.Context) (Student, error)
	MyProfile(ctx context.Context) (Profile, error)
	MyEnrollment(ctx context.Context) (Enrollment, error)
	SetPhoto(ctx context.Context, studentID uuid.UUID, up PhotoUpload) (Student, error)
	DeletePhoto(ctx context.Context, studentID uuid.UUID) (Student, error)
	// OpenPhoto returns the photo's content type and bytes; the caller closes it.
	OpenPhoto(ctx context.Context, studentID uuid.UUID) (string, io.ReadCloser, error)

	// Parents panel P1 (parent.go). CreateGuardianAccount gives a guardian a
	// login; the rest find the guardian from the login and only ever return
	// children linked to them (anyone else's id gets 404).
	CreateGuardianAccount(ctx context.Context, guardianID uuid.UUID, in AccountInput) (Guardian, error)
	CurrentGuardian(ctx context.Context) (Guardian, error)
	MyChildren(ctx context.Context) ([]Child, error)
	ChildProfile(ctx context.Context, studentID uuid.UUID) (Profile, error)
	ChildEnrollment(ctx context.Context, studentID uuid.UUID) (Enrollment, error)

	// Usage checks used by the academics module before deletes.
	SectionInUse(ctx context.Context, sectionID uuid.UUID) (bool, error)
	AcademicYearInUse(ctx context.Context, yearID uuid.UUID) (bool, error)
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	store     storage.Storage
	scope     SectionScope
	accounts  Accounts
	now       func() time.Time
}

// NewService builds the students service. store holds uploaded documents.
func NewService(pool *pgxpool.Pool, ac Academics, store storage.Storage, opts ...Option) Service {
	s := &service{repo: newRepository(pool), academics: ac, store: store, scope: allSections{}, now: time.Now}
	for _, o := range opts {
		o(s)
	}
	return s
}

// ------------------------------------------------------------ admission

// Admit creates the student, their guardians and their first enrollment in
// ONE transaction (CLAUDE.md rule 10): if any step fails, nothing is saved.
func (s *service) Admit(ctx context.Context, in AdmissionInput) (Profile, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Profile{}, err
	}
	if err := validateStudent(in.Student, "student."); err != nil {
		return Profile{}, err
	}
	if err := validateGuardianLinks(in.Guardians); err != nil {
		return Profile{}, err
	}
	// Cross-module checks happen before the transaction: academics owns its
	// tables, so we ask its service instead of joining them.
	place, err := s.resolvePlacement(ctx, in.Placement, "enrollment.")
	if err != nil {
		return Profile{}, err
	}

	var studentID uuid.UUID
	err = s.repo.inTxAudit(ctx, func(q *studentsdb.Queries, tx pgx.Tx) error {
		code := strings.TrimSpace(in.StudentCode)
		if code == "" {
			n, err := q.NextStudentCode(ctx, studentsdb.NextStudentCodeParams{SchoolID: sid, Year: int32(place.Year.StartDate.Year())})
			if err != nil {
				return wrap("next student code", err)
			}
			code = fmt.Sprintf("%d%04d", place.Year.StartDate.Year(), n)
		}

		st, err := s.insertStudent(ctx, q, sid, code, in.Student)
		if err != nil {
			return err
		}
		studentID = st.ID

		for i, link := range in.Guardians {
			if err := s.linkGuardian(ctx, q, sid, st.ID, link, fmt.Sprintf("guardians[%d].", i)); err != nil {
				return err
			}
		}
		if _, err = s.insertEnrollment(ctx, q, sid, st.ID, place, nil, "enrollment.roll"); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "student.admit", Entity: "student", EntityID: &st.ID,
			After: map[string]any{"full_name": st.FullName, "student_code": st.StudentCode, "class_name": place.Class.Name, "section_name": place.Section.Name}})
	})
	if err != nil {
		return Profile{}, err
	}
	return s.GetStudent(ctx, studentID)
}

func (s *service) insertStudent(ctx context.Context, q *studentsdb.Queries, sid uuid.UUID, code string, in StudentInput) (studentsdb.Student, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return studentsdb.Student{}, err
	}
	admission := s.today()
	if in.AdmissionDate != nil {
		admission = *in.AdmissionDate
	}
	st, err := q.CreateStudent(ctx, studentsdb.CreateStudentParams{
		ID: id, SchoolID: sid, StudentCode: code,
		FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
		DateOfBirth: in.DateOfBirth, Gender: in.Gender, BloodGroup: in.BloodGroup, Religion: in.Religion,
		BirthRegistrationNo: strings.TrimSpace(in.BirthRegistrationNo), Phone: strings.TrimSpace(in.Phone), Email: in.Email,
		PresentAddress: in.PresentAddress, PermanentAddress: in.PermanentAddress, AdmissionDate: admission,
	})
	if pgConstraint(err) == "uq_students_code" {
		return studentsdb.Student{}, ErrStudentCodeUsed
	}
	if err != nil {
		return studentsdb.Student{}, wrap("create student", err)
	}
	return st, nil
}

func (s *service) insertEnrollment(ctx context.Context, q *studentsdb.Queries, sid, studentID uuid.UUID, p resolvedPlacement, from *uuid.UUID, rollField string) (studentsdb.Enrollment, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return studentsdb.Enrollment{}, err
	}
	e, err := q.CreateEnrollment(ctx, studentsdb.CreateEnrollmentParams{
		ID: id, SchoolID: sid, StudentID: studentID, AcademicYearID: p.Year.ID,
		ClassID: p.Class.ID, SectionID: p.Section.ID, Roll: int32(p.Roll), PromotedFromID: from,
	})
	switch pgConstraint(err) {
	case "":
	case "uq_enrollments_roll":
		return studentsdb.Enrollment{}, errRollTaken(rollField, p.Roll)
	case "uq_enrollments_student_year":
		return studentsdb.Enrollment{}, httpx.NewError(409, "already_enrolled", "the student is already enrolled in this academic year")
	}
	if err != nil {
		return studentsdb.Enrollment{}, wrap("create enrollment", err)
	}
	return e, nil
}

// today is the current date in Asia/Dhaka (schools think in local dates).
func (s *service) today() time.Time {
	loc, err := time.LoadLocation("Asia/Dhaka")
	if err != nil {
		loc = time.FixedZone("BDT", 6*60*60) // Bangladesh has no DST
	}
	y, m, d := s.now().In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// ------------------------------------------------------------- students

func (s *service) ListStudents(ctx context.Context, f ListFilter, p httpx.Page) ([]ListItem, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	var yearID uuid.UUID
	if f.AcademicYearID != nil {
		yearID = *f.AcademicYearID
	} else {
		y, err := s.academics.GetActiveAcademicYear(ctx)
		if err != nil {
			return nil, 0, err
		}
		yearID = y.ID
	}

	// Teachers only see their own sections. nil = no restriction; an empty
	// (non-nil) slice matches nothing.
	var sectionIDs []uuid.UUID
	all, allowed, err := s.scopeSet(ctx)
	if err != nil {
		return nil, 0, err
	}
	if !all {
		if f.SectionID != nil && !allowed[*f.SectionID] {
			return nil, 0, errSectionNotAssigned
		}
		sectionIDs = make([]uuid.UUID, 0, len(allowed))
		for id := range allowed {
			sectionIDs = append(sectionIDs, id)
		}
	}

	search := strings.TrimSpace(f.Search)
	rows, err := s.repo.q.ListStudents(ctx, studentsdb.ListStudentsParams{
		SchoolID: sid, AcademicYearID: yearID, ClassID: f.ClassID, SectionID: f.SectionID, SectionIds: sectionIDs,
		Status: f.Status, Search: search, Lim: p.Limit(), Off: p.Offset(),
	})
	if err != nil {
		return nil, 0, wrap("list students", err)
	}
	total, err := s.repo.q.CountStudents(ctx, studentsdb.CountStudentsParams{
		SchoolID: sid, AcademicYearID: yearID, ClassID: f.ClassID, SectionID: f.SectionID, SectionIds: sectionIDs,
		Status: f.Status, Search: search,
	})
	if err != nil {
		return nil, 0, wrap("count students", err)
	}

	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return nil, 0, err
	}
	out := make([]ListItem, len(rows))
	for i, r := range rows {
		e := Enrollment{
			ID: r.EnrollmentID, StudentID: r.ID, AcademicYearID: yearID,
			ClassID: r.ClassID, SectionID: r.SectionID, Roll: int(r.Roll), Status: r.EnrollmentStatus,
		}
		cat.name(&e)
		out[i] = ListItem{
			Student: toStudent(studentsdb.Student{
				ID: r.ID, SchoolID: r.SchoolID, StudentCode: r.StudentCode, FullName: r.FullName, FullNameBn: r.FullNameBn,
				DateOfBirth: r.DateOfBirth, Gender: r.Gender, BloodGroup: r.BloodGroup, Religion: r.Religion,
				BirthRegistrationNo: r.BirthRegistrationNo, Phone: r.Phone, Email: r.Email,
				PresentAddress: r.PresentAddress, PermanentAddress: r.PermanentAddress,
				AdmissionDate: r.AdmissionDate, Status: r.Status, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
				UserID: r.UserID, PhotoKey: r.PhotoKey,
			}),
			Enrollment: e,
		}
	}
	return out, total, nil
}

func (s *service) GetStudent(ctx context.Context, id uuid.UUID) (Profile, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Profile{}, err
	}
	st, err := s.repo.q.GetStudent(ctx, studentsdb.GetStudentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Profile{}, ErrStudentNotFound
	}
	if err != nil {
		return Profile{}, wrap("get student", err)
	}

	guardians, err := s.listLinkedGuardians(ctx, s.repo.q, sid, id)
	if err != nil {
		return Profile{}, err
	}
	enrRows, err := s.repo.q.ListStudentEnrollments(ctx, studentsdb.ListStudentEnrollmentsParams{StudentID: id, SchoolID: sid})
	if err != nil {
		return Profile{}, wrap("list enrollments", err)
	}
	if err := s.checkStudentInScope(ctx, enrRows); err != nil {
		return Profile{}, err
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return Profile{}, err
	}
	enrollments := make([]Enrollment, len(enrRows))
	for i, r := range enrRows {
		enrollments[i] = toEnrollment(r)
		cat.name(&enrollments[i])
		if y, err := s.academics.GetAcademicYear(ctx, r.AcademicYearID); err == nil {
			enrollments[i].AcademicYearName = y.Name
		}
	}
	docRows, err := s.repo.q.ListDocuments(ctx, studentsdb.ListDocumentsParams{StudentID: id, SchoolID: sid})
	if err != nil {
		return Profile{}, wrap("list documents", err)
	}
	docs := make([]Document, len(docRows))
	for i, d := range docRows {
		docs[i] = toDocument(d)
	}
	return Profile{Student: toStudent(st), Guardians: guardians, Enrollments: enrollments, Documents: docs}, nil
}

func (s *service) UpdateStudent(ctx context.Context, id uuid.UUID, in StudentInput) (Student, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Student{}, err
	}
	if err := validateStudent(in, ""); err != nil {
		return Student{}, err
	}
	current, err := s.repo.q.GetStudent(ctx, studentsdb.GetStudentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Student{}, ErrStudentNotFound
	}
	if err != nil {
		return Student{}, wrap("get student", err)
	}
	admission := current.AdmissionDate
	if in.AdmissionDate != nil {
		admission = *in.AdmissionDate
	}
	status := in.Status
	if status == "" {
		status = current.Status
	}
	st, err := s.repo.q.UpdateStudent(ctx, studentsdb.UpdateStudentParams{
		ID: id, SchoolID: sid,
		FullName: strings.TrimSpace(in.FullName), FullNameBn: strings.TrimSpace(in.FullNameBn),
		DateOfBirth: in.DateOfBirth, Gender: in.Gender, BloodGroup: in.BloodGroup, Religion: in.Religion,
		BirthRegistrationNo: strings.TrimSpace(in.BirthRegistrationNo), Phone: strings.TrimSpace(in.Phone), Email: in.Email,
		PresentAddress: in.PresentAddress, PermanentAddress: in.PermanentAddress, AdmissionDate: admission, Status: status,
	})
	if err != nil {
		return Student{}, wrap("update student", err)
	}
	return toStudent(st), nil
}

// checkStudentInScope hides students outside the caller's sections. It
// answers 404 (not 403) so a teacher cannot probe which IDs exist.
func (s *service) checkStudentInScope(ctx context.Context, enrollments []studentsdb.Enrollment) error {
	all, allowed, err := s.scopeSet(ctx)
	if err != nil || all {
		return err
	}
	for _, e := range enrollments {
		if allowed[e.SectionID] {
			return nil
		}
	}
	return ErrStudentNotFound
}

// DeleteStudent soft-deletes the student and their enrollments together.
func (s *service) DeleteStudent(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	return s.repo.inTxAudit(ctx, func(q *studentsdb.Queries, tx pgx.Tx) error {
		st, err := q.GetStudent(ctx, studentsdb.GetStudentParams{ID: id, SchoolID: sid})
		if err != nil {
			if isNotFound(err) {
				return ErrStudentNotFound
			}
			return wrap("get student", err)
		}
		if err := q.SoftDeleteStudentEnrollments(ctx, studentsdb.SoftDeleteStudentEnrollmentsParams{StudentID: id, SchoolID: sid}); err != nil {
			return wrap("delete enrollments", err)
		}
		if err := q.SoftDeleteStudent(ctx, studentsdb.SoftDeleteStudentParams{ID: id, SchoolID: sid}); err != nil {
			return wrap("delete student", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "student.delete", Entity: "student", EntityID: &id,
			Before: map[string]any{"full_name": st.FullName, "student_code": st.StudentCode}})
	})
}

// ----------------------------------------------------------- validation

var (
	genders     = map[string]bool{"male": true, "female": true, "other": true}
	bloodGroups = map[string]bool{"": true, "A+": true, "A-": true, "B+": true, "B-": true, "AB+": true, "AB-": true, "O+": true, "O-": true}
	statuses    = map[string]bool{"": true, StatusActive: true, StatusTransferred: true, StatusGraduated: true, StatusDropped: true}
	relations   = map[string]bool{"father": true, "mother": true, "guardian": true, "brother": true, "sister": true, "uncle": true, "aunt": true, "grandparent": true, "other": true}
)

// validateStudent checks rules the handler's struct tags can't express (and
// that CSV import, which has no struct tags, also needs).
func validateStudent(in StudentInput, prefix string) error {
	d := map[string]any{}
	if strings.TrimSpace(in.FullName) == "" {
		d[prefix+"full_name"] = "is required"
	}
	if !genders[in.Gender] {
		d[prefix+"gender"] = "must be one of: male female other"
	}
	if !bloodGroups[in.BloodGroup] {
		d[prefix+"blood_group"] = "must be one of: A+ A- B+ B- AB+ AB- O+ O-"
	}
	if !statuses[in.Status] {
		d[prefix+"status"] = "must be one of: active transferred graduated dropped"
	}
	if brn := strings.TrimSpace(in.BirthRegistrationNo); brn != "" && !isDigits(brn, 17) {
		d[prefix+"birth_registration_no"] = "must be 17 digits"
	}
	if in.DateOfBirth != nil && in.DateOfBirth.After(time.Now()) {
		d[prefix+"date_of_birth"] = "cannot be in the future"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

func validateGuardianInput(in GuardianInput, prefix string) map[string]any {
	d := map[string]any{}
	if strings.TrimSpace(in.FullName) == "" {
		d[prefix+"full_name"] = "is required"
	}
	if !IsBDPhone(in.Phone) {
		d[prefix+"phone"] = "must be a Bangladeshi mobile number like 01712345678"
	}
	return d
}

func validateGuardianLinks(links []GuardianLink) error {
	if len(links) == 0 {
		return errInvalid(map[string]any{"guardians": "at least one guardian is required"})
	}
	d := map[string]any{}
	primaries := 0
	for i, l := range links {
		p := fmt.Sprintf("guardians[%d].", i)
		if (l.GuardianID == nil) == (l.New == nil) {
			d[p+"guardian_id"] = "give either guardian_id or new guardian details"
		}
		if l.New != nil {
			for k, v := range validateGuardianInput(*l.New, p) {
				d[k] = v
			}
		}
		if !relations[l.Relation] {
			d[p+"relation"] = "must be one of: father mother guardian brother sister uncle aunt grandparent other"
		}
		if l.IsPrimary {
			primaries++
		}
	}
	if primaries > 1 {
		d["guardians"] = "only one guardian can be primary"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// IsBDPhone accepts 11-digit Bangladeshi mobile numbers (01[3-9]XXXXXXXX),
// optionally prefixed with +88 or 88.
func IsBDPhone(p string) bool {
	p = NormalizePhone(p)
	return len(p) == 11 && strings.HasPrefix(p, "01") && p[2] >= '3' && p[2] <= '9' && isDigits(p, 11)
}

// NormalizePhone strips spaces, dashes and the +88 country prefix.
func NormalizePhone(p string) string {
	p = strings.NewReplacer(" ", "", "-", "").Replace(strings.TrimSpace(p))
	p = strings.TrimPrefix(p, "+")
	if strings.HasPrefix(p, "880") {
		p = p[2:]
	}
	return p
}

func isDigits(s string, n int) bool {
	if len(s) != n {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// -------------------------------------------------------------- mapping

func toStudent(r studentsdb.Student) Student {
	return Student{
		ID: r.ID, StudentCode: r.StudentCode, FullName: r.FullName, FullNameBn: r.FullNameBn,
		DateOfBirth: r.DateOfBirth, Gender: r.Gender, BloodGroup: r.BloodGroup, Religion: r.Religion,
		BirthRegistrationNo: r.BirthRegistrationNo, Phone: r.Phone, Email: r.Email,
		PresentAddress: r.PresentAddress, PermanentAddress: r.PermanentAddress,
		AdmissionDate: r.AdmissionDate, Status: r.Status, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		UserID: r.UserID, PhotoKey: r.PhotoKey,
	}
}

func toEnrollment(r studentsdb.Enrollment) Enrollment {
	return Enrollment{
		ID: r.ID, StudentID: r.StudentID, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID,
		SectionID: r.SectionID, Roll: int(r.Roll), Status: r.Status, PromotedFromID: r.PromotedFromID,
		CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toGuardian(r studentsdb.Guardian) Guardian {
	return Guardian{
		ID: r.ID, FullName: r.FullName, FullNameBn: r.FullNameBn, Phone: r.Phone, Email: r.Email,
		Occupation: r.Occupation, NID: r.Nid, Address: r.Address, UserID: r.UserID, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toDocument(r studentsdb.StudentDocument) Document {
	return Document{
		ID: r.ID, StudentID: r.StudentID, Kind: r.Kind, FileName: r.FileName, ContentType: r.ContentType,
		SizeBytes: r.SizeBytes, StorageKey: r.StorageKey, CreatedAt: r.CreatedAt,
	}
}
