package staff

import (
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// ---------------------------------------------------------------- requests

type staffBody struct {
	EmployeeCode  string      `json:"employee_code" validate:"required,max=30"`
	FullName      string      `json:"full_name" validate:"required,max=150"`
	FullNameBn    string      `json:"full_name_bn" validate:"max=150"`
	StaffType     string      `json:"staff_type" validate:"required,oneof=teacher admin accountant librarian support"`
	Designation   string      `json:"designation" validate:"max=100"`
	Gender        string      `json:"gender" validate:"required,oneof=male female other"`
	Phone         string      `json:"phone" validate:"max=20"`
	Email         *string     `json:"email" validate:"omitempty,email,max=254"`
	DateOfBirth   *httpx.Date `json:"date_of_birth"`
	JoiningDate   *httpx.Date `json:"joining_date"`
	NID           string      `json:"nid" validate:"max=20"`
	Qualification string      `json:"qualification" validate:"max=200"`
	Address       string      `json:"address" validate:"max=500"`
	Status        string      `json:"status" validate:"omitempty,oneof=active on_leave resigned retired"`
}

func (b staffBody) input() StaffInput {
	in := StaffInput{
		EmployeeCode: b.EmployeeCode, FullName: b.FullName, FullNameBn: b.FullNameBn, StaffType: b.StaffType,
		Designation: b.Designation, Gender: b.Gender, Phone: b.Phone, Email: b.Email, NID: b.NID,
		Qualification: b.Qualification, Address: b.Address, Status: b.Status,
	}
	if b.DateOfBirth != nil {
		in.DateOfBirth = &b.DateOfBirth.Time
	}
	if b.JoiningDate != nil {
		in.JoiningDate = &b.JoiningDate.Time
	}
	return in
}

// createStaffRequest embeds staffBody: Go promotes the embedded fields, so
// the JSON is flat ({"full_name": ..., "user_id": ...}).
type createStaffRequest struct {
	staffBody
	UserID *string `json:"user_id" validate:"omitempty,uuid"`
}

func (r createStaffRequest) input() StaffInput {
	in := r.staffBody.input()
	if r.UserID != nil {
		id := uuid.MustParse(*r.UserID)
		in.UserID = &id
	}
	return in
}

type accountRequest struct {
	Email    string `json:"email" validate:"required,email,max=254"`
	Password string `json:"password" validate:"required,min=8,max=72"`
}

type assignmentRequest struct {
	StaffID        string  `json:"staff_id" validate:"required,uuid"`
	SectionID      string  `json:"section_id" validate:"required,uuid"`
	SubjectID      string  `json:"subject_id" validate:"required,uuid"`
	AcademicYearID *string `json:"academic_year_id" validate:"omitempty,uuid"`
}

type matrixItem struct {
	SubjectID string  `json:"subject_id" validate:"required,uuid"`
	StaffID   *string `json:"staff_id" validate:"omitempty,uuid"`
}

type sectionAssignmentsRequest struct {
	AcademicYearID *string      `json:"academic_year_id" validate:"omitempty,uuid"`
	Items          []matrixItem `json:"items" validate:"max=50,dive"`
}

type classTeacherRequest struct {
	StaffID        string  `json:"staff_id" validate:"required,uuid"`
	AcademicYearID *string `json:"academic_year_id" validate:"omitempty,uuid"`
}

// optUUID parses an already-validated optional UUID string.
func optUUID(s *string) *uuid.UUID {
	if s == nil {
		return nil
	}
	id := uuid.MustParse(*s)
	return &id
}

// --------------------------------------------------------------- responses

type staffResponse struct {
	ID            uuid.UUID   `json:"id"`
	UserID        *uuid.UUID  `json:"user_id"`
	HasLogin      bool        `json:"has_login"`
	EmployeeCode  string      `json:"employee_code"`
	FullName      string      `json:"full_name"`
	FullNameBn    string      `json:"full_name_bn"`
	StaffType     string      `json:"staff_type"`
	Designation   string      `json:"designation"`
	Gender        string      `json:"gender"`
	Phone         string      `json:"phone"`
	Email         *string     `json:"email"`
	DateOfBirth   *httpx.Date `json:"date_of_birth"`
	JoiningDate   *httpx.Date `json:"joining_date"`
	NID           string      `json:"nid"`
	Qualification string      `json:"qualification"`
	Address       string      `json:"address"`
	Status        string      `json:"status"`
	HasPhoto      bool        `json:"has_photo"`
	CreatedAt     time.Time   `json:"created_at"`
	UpdatedAt     time.Time   `json:"updated_at"`
}

func optDate(t *time.Time) *httpx.Date {
	if t == nil {
		return nil
	}
	d := httpx.NewDate(*t)
	return &d
}

func toStaffResponse(s Staff) staffResponse {
	return staffResponse{
		ID: s.ID, UserID: s.UserID, HasLogin: s.UserID != nil, EmployeeCode: s.EmployeeCode,
		FullName: s.FullName, FullNameBn: s.FullNameBn, StaffType: s.StaffType, Designation: s.Designation,
		Gender: s.Gender, Phone: s.Phone, Email: s.Email, DateOfBirth: optDate(s.DateOfBirth),
		JoiningDate: optDate(s.JoiningDate), NID: s.NID, Qualification: s.Qualification, Address: s.Address,
		Status: s.Status, HasPhoto: s.PhotoKey != nil, CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
}

type assignmentResponse struct {
	ID             uuid.UUID `json:"id"`
	StaffID        uuid.UUID `json:"staff_id"`
	StaffName      string    `json:"staff_name"`
	AcademicYearID uuid.UUID `json:"academic_year_id"`
	ClassID        uuid.UUID `json:"class_id"`
	ClassName      string    `json:"class_name"`
	SectionID      uuid.UUID `json:"section_id"`
	SectionName    string    `json:"section_name"`
	SubjectID      uuid.UUID `json:"subject_id"`
	SubjectCode    string    `json:"subject_code"`
	SubjectName    string    `json:"subject_name"`
}

func toAssignmentResponse(a Assignment) assignmentResponse {
	return assignmentResponse{
		ID: a.ID, StaffID: a.StaffID, StaffName: a.StaffName, AcademicYearID: a.AcademicYearID,
		ClassID: a.ClassID, ClassName: a.ClassName, SectionID: a.SectionID, SectionName: a.SectionName,
		SubjectID: a.SubjectID, SubjectCode: a.SubjectCode, SubjectName: a.SubjectName,
	}
}

type classTeacherResponse struct {
	ID             uuid.UUID `json:"id"`
	StaffID        uuid.UUID `json:"staff_id"`
	StaffName      string    `json:"staff_name"`
	AcademicYearID uuid.UUID `json:"academic_year_id"`
	ClassID        uuid.UUID `json:"class_id"`
	ClassName      string    `json:"class_name"`
	SectionID      uuid.UUID `json:"section_id"`
	SectionName    string    `json:"section_name"`
}

func toClassTeacherResponse(c ClassTeacher) classTeacherResponse {
	return classTeacherResponse{
		ID: c.ID, StaffID: c.StaffID, StaffName: c.StaffName, AcademicYearID: c.AcademicYearID,
		ClassID: c.ClassID, ClassName: c.ClassName, SectionID: c.SectionID, SectionName: c.SectionName,
	}
}

type profileResponse struct {
	staffResponse
	Assignments    []assignmentResponse   `json:"assignments"`
	ClassTeacherOf []classTeacherResponse `json:"class_teacher_of"`
}

func toProfileResponse(p Profile) profileResponse {
	return profileResponse{
		staffResponse:  toStaffResponse(p.Staff),
		Assignments:    mapSlice(p.Assignments, toAssignmentResponse),
		ClassTeacherOf: mapSlice(p.ClassTeacherOf, toClassTeacherResponse),
	}
}

type assignmentsResponse struct {
	Data []assignmentResponse `json:"data"`
}

type classTeachersResponse struct {
	Data []classTeacherResponse `json:"data"`
}

func mapSlice[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, v := range in {
		out[i] = f(v)
	}
	return out
}

// contactBody is PUT /staff/me: the fields staff may change themselves.
type contactBody struct {
	Phone         string `json:"phone"`
	Address       string `json:"address"`
	Qualification string `json:"qualification"`
}

func (b contactBody) input() ContactInput {
	return ContactInput{Phone: b.Phone, Address: b.Address, Qualification: b.Qualification}
}
