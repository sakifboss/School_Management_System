package students

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Student panel S1: student logins, "who is the logged-in student", and
// student photos. A student never passes their own id: everything here is
// found from the login (auth principal), so changing an id in a URL can't
// reach another student's records.

// RoleStudent is the system role a student login gets.
const RoleStudent = "student"

// MaxPhotoBytes is the largest student photo accepted (2 MiB).
const MaxPhotoBytes = 2 << 20

// photoTypes maps accepted photo types (sniffed from the bytes) to the
// stored file's extension.
var photoTypes = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}

func photoContentType(key string) string {
	for ct, ext := range photoTypes {
		if strings.HasSuffix(key, ext) {
			return ct
		}
	}
	return "application/octet-stream"
}

var (
	// ErrNotStudent: the login is not linked to a student record.
	ErrNotStudent = httpx.NewError(http.StatusNotFound, "not_student", "your login is not linked to a student record")
	// ErrNotEnrolled: the student has no enrollment in the active academic year.
	ErrNotEnrolled   = httpx.NewError(http.StatusNotFound, "not_enrolled", "you are not enrolled in the active academic year")
	ErrAccountExists = httpx.NewError(http.StatusConflict, "account_exists", "this student already has a login")
	errNoStore       = httpx.NewError(http.StatusServiceUnavailable, "storage_unavailable", "file storage is not configured")
	errNoPhoto       = httpx.NewError(http.StatusNotFound, "photo_not_found", "this student has no photo")
)

// Accounts is what this module needs from the auth module to create logins.
// Declared here (consumer side) so students doesn't depend on all of auth.
type Accounts interface {
	CreateUser(ctx context.Context, in authmod.CreateUserInput) (authmod.User, error)
}

// WithAccounts lets the service create student logins.
func WithAccounts(a Accounts) Option { return func(s *service) { s.accounts = a } }

// AccountInput creates a login for a student.
type AccountInput struct {
	Email    string
	Password string
}

// PhotoUpload is one photo file. ContentType must be sniffed from the
// bytes by the caller, never taken from the client.
type PhotoUpload struct {
	ContentType string
	Size        int64
	Body        io.Reader
}

// CreateAccount gives a student a login with the "student" role. Only an
// active student gets one, and only once.
func (s *service) CreateAccount(ctx context.Context, studentID uuid.UUID, in AccountInput) (Student, error) {
	if s.accounts == nil {
		return Student{}, errors.New("students: no accounts service configured")
	}
	cur, err := s.getStudent(ctx, studentID)
	if err != nil {
		return Student{}, err
	}
	if cur.UserID != nil {
		return Student{}, ErrAccountExists
	}
	if cur.Status != StatusActive {
		return Student{}, errInvalid(map[string]any{"status": "only active students get a login"})
	}
	sid, _ := tenant.SchoolID(ctx)
	phone := cur.Phone
	u, err := s.accounts.CreateUser(ctx, authmod.CreateUserInput{
		SchoolID: &sid, Email: strings.TrimSpace(in.Email), Password: in.Password,
		FullName: cur.FullName, Phone: phone, Roles: []string{RoleStudent},
	})
	if err != nil {
		return Student{}, err // e.g. 409 email_taken or 422, passed through as-is
	}
	var out Student
	err = s.repo.inTxAudit(ctx, func(q *studentsdb.Queries, tx pgx.Tx) error {
		r, err := q.SetStudentUser(ctx, studentsdb.SetStudentUserParams{ID: studentID, SchoolID: sid, UserID: &u.ID})
		if err != nil {
			if isNotFound(err) {
				return ErrStudentNotFound
			}
			return wrap("link account", err)
		}
		out = toStudent(r)
		return audit.Record(ctx, tx, audit.Entry{Action: "student.account_create", Entity: "student", EntityID: &studentID,
			After: map[string]any{"full_name": cur.FullName, "email": u.Email, "role": RoleStudent}})
	})
	return out, err
}

// CurrentStudent is the student record linked to the logged-in user.
func (s *service) CurrentStudent(ctx context.Context) (Student, error) {
	p := auth.FromContext(ctx)
	if p == nil {
		return Student{}, httpx.ErrUnauthorized
	}
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Student{}, err
	}
	r, err := s.repo.q.GetStudentByUser(ctx, studentsdb.GetStudentByUserParams{UserID: &p.UserID, SchoolID: sid})
	if isNotFound(err) {
		return Student{}, ErrNotStudent
	}
	if err != nil {
		return Student{}, wrap("get student by user", err)
	}
	return toStudent(r), nil
}

// MyProfile is the logged-in student's own record: personal data, guardians
// and enrollments (newest first). Office documents are left out.
func (s *service) MyProfile(ctx context.Context) (Profile, error) {
	me, err := s.CurrentStudent(ctx)
	if err != nil {
		return Profile{}, err
	}
	return s.profileOf(ctx, me)
}

// profileOf is the self-service view of one student (no scope, no documents).
func (s *service) profileOf(ctx context.Context, me Student) (Profile, error) {
	sid, _ := tenant.SchoolID(ctx)
	guardians, err := s.listLinkedGuardians(ctx, s.repo.q, sid, me.ID)
	if err != nil {
		return Profile{}, err
	}
	rows, err := s.repo.q.ListStudentEnrollments(ctx, studentsdb.ListStudentEnrollmentsParams{StudentID: me.ID, SchoolID: sid})
	if err != nil {
		return Profile{}, wrap("list enrollments", err)
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return Profile{}, err
	}
	enrollments := make([]Enrollment, len(rows))
	for i, r := range rows {
		enrollments[i] = toEnrollment(r)
		cat.name(&enrollments[i])
		if y, err := s.academics.GetAcademicYear(ctx, r.AcademicYearID); err == nil {
			enrollments[i].AcademicYearName = y.Name
		}
	}
	return Profile{Student: me, Guardians: guardians, Enrollments: enrollments, Documents: []Document{}}, nil
}

// MyEnrollment is the logged-in student's enrollment in the active
// academic year, with class, section and year names. It applies no section
// scope: it only ever returns the caller's own enrollment.
func (s *service) MyEnrollment(ctx context.Context) (Enrollment, error) {
	me, err := s.CurrentStudent(ctx)
	if err != nil {
		return Enrollment{}, err
	}
	return s.enrollmentOf(ctx, me.ID)
}

// enrollmentOf is a student's active-year enrollment with names (no scope:
// callers have already checked the caller may see this student).
func (s *service) enrollmentOf(ctx context.Context, studentID uuid.UUID) (Enrollment, error) {
	y, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		if httpx.AsAppError(err).Status == http.StatusNotFound {
			return Enrollment{}, ErrNotEnrolled
		}
		return Enrollment{}, err
	}
	sid, _ := tenant.SchoolID(ctx)
	r, err := s.repo.q.GetStudentYearEnrollment(ctx, studentsdb.GetStudentYearEnrollmentParams{
		StudentID: studentID, AcademicYearID: y.ID, SchoolID: sid,
	})
	if isNotFound(err) {
		return Enrollment{}, ErrNotEnrolled
	}
	if err != nil {
		return Enrollment{}, wrap("get enrollment", err)
	}
	out := toEnrollment(r)
	out.AcademicYearName = y.Name
	if cat, err := s.loadCatalog(ctx); err == nil {
		cat.name(&out)
	}
	return out, nil
}

// ------------------------------------------------------------ photos

// SetPhoto replaces a student's photo (office, students:write).
func (s *service) SetPhoto(ctx context.Context, studentID uuid.UUID, up PhotoUpload) (Student, error) {
	cur, err := s.getStudent(ctx, studentID)
	if err != nil {
		return Student{}, err
	}
	if s.store == nil {
		return Student{}, errNoStore
	}
	ext, ok := photoTypes[up.ContentType]
	if !ok {
		return Student{}, errInvalid(map[string]any{"file": "must be a JPEG, PNG or WebP image"})
	}
	if up.Size <= 0 || up.Size > MaxPhotoBytes {
		return Student{}, errInvalid(map[string]any{"file": "must be between 1 byte and 2 MB"})
	}
	sid, _ := tenant.SchoolID(ctx)
	id, err := uuid.NewV7()
	if err != nil {
		return Student{}, err
	}
	// A new key per upload, so browsers never show a cached old photo.
	key := path.Join("schools", sid.String(), "students", cur.ID.String(), "photo-"+id.String()+ext)
	n, err := s.store.Put(ctx, key, io.LimitReader(up.Body, MaxPhotoBytes+1))
	if err != nil {
		return Student{}, wrap("store photo", err)
	}
	if n > MaxPhotoBytes {
		_ = s.store.Delete(ctx, key)
		return Student{}, errInvalid(map[string]any{"file": "must be between 1 byte and 2 MB"})
	}
	out, err := s.setPhotoKey(ctx, cur, &key)
	if err != nil {
		_ = s.store.Delete(ctx, key)
	}
	return out, err
}

// DeletePhoto removes a student's photo (office, students:write).
func (s *service) DeletePhoto(ctx context.Context, studentID uuid.UUID) (Student, error) {
	cur, err := s.getStudent(ctx, studentID)
	if err != nil {
		return Student{}, err
	}
	return s.setPhotoKey(ctx, cur, nil)
}

// setPhotoKey records the new key (nil = no photo), then removes the old file.
func (s *service) setPhotoKey(ctx context.Context, cur Student, key *string) (Student, error) {
	sid, _ := tenant.SchoolID(ctx)
	r, err := s.repo.q.SetStudentPhoto(ctx, studentsdb.SetStudentPhotoParams{ID: cur.ID, SchoolID: sid, PhotoKey: key})
	if isNotFound(err) {
		return Student{}, ErrStudentNotFound
	}
	if err != nil {
		return Student{}, wrap("set photo", err)
	}
	if cur.PhotoKey != nil && s.store != nil {
		_ = s.store.Delete(ctx, *cur.PhotoKey) // an orphan file is harmless; the row is what counts
	}
	return toStudent(r), nil
}

// OpenPhoto returns a student's photo. Staff with students:read see the
// students in their scope; a student only their own; a guardian their linked
// children. Anyone else gets 404,
// so the endpoint never reveals which students exist.
func (s *service) OpenPhoto(ctx context.Context, studentID uuid.UUID) (string, io.ReadCloser, error) {
	if s.store == nil {
		return "", nil, errNoStore
	}
	var st Student
	p := auth.FromContext(ctx)
	if p != nil && p.Has(PermRead) {
		prof, err := s.GetStudent(ctx, studentID) // applies the section scope
		if err != nil {
			return "", nil, err
		}
		st = prof.Student
	} else {
		var err error
		if st, err = s.ownOrChild(ctx, studentID); err != nil {
			return "", nil, err
		}
	}
	if st.PhotoKey == nil {
		return "", nil, errNoPhoto
	}
	rc, err := s.store.Open(ctx, *st.PhotoKey)
	if errors.Is(err, storage.ErrNotFound) {
		return "", nil, errNoPhoto
	}
	if err != nil {
		return "", nil, wrap("open photo", err)
	}
	return photoContentType(*st.PhotoKey), rc, nil
}

// getStudent loads one student of the school (no section scope: callers
// are write endpoints guarded by students:write).
func (s *service) getStudent(ctx context.Context, id uuid.UUID) (Student, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Student{}, err
	}
	r, err := s.repo.q.GetStudent(ctx, studentsdb.GetStudentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Student{}, ErrStudentNotFound
	}
	if err != nil {
		return Student{}, wrap("get student", err)
	}
	return toStudent(r), nil
}
