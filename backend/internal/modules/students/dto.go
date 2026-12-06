package students

import (
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// ---------------------------------------------------------------- requests

type studentBody struct {
	FullName            string      `json:"full_name" validate:"required,max=150"`
	FullNameBn          string      `json:"full_name_bn" validate:"max=150"`
	DateOfBirth         *httpx.Date `json:"date_of_birth"`
	Gender              string      `json:"gender" validate:"required,oneof=male female other"`
	BloodGroup          string      `json:"blood_group" validate:"omitempty,oneof=A+ A- B+ B- AB+ AB- O+ O-"`
	Religion            string      `json:"religion" validate:"max=50"`
	BirthRegistrationNo string      `json:"birth_registration_no" validate:"omitempty,len=17,numeric"`
	Phone               string      `json:"phone" validate:"max=20"`
	Email               *string     `json:"email" validate:"omitempty,email,max=254"`
	PresentAddress      string      `json:"present_address" validate:"max=500"`
	PermanentAddress    string      `json:"permanent_address" validate:"max=500"`
	AdmissionDate       *httpx.Date `json:"admission_date"`
	Status              string      `json:"status" validate:"omitempty,oneof=active transferred graduated dropped"`
}

func (b studentBody) input() StudentInput {
	in := StudentInput{
		FullName: b.FullName, FullNameBn: b.FullNameBn, Gender: b.Gender, BloodGroup: b.BloodGroup,
		Religion: b.Religion, BirthRegistrationNo: b.BirthRegistrationNo, Phone: b.Phone, Email: b.Email,
		PresentAddress: b.PresentAddress, PermanentAddress: b.PermanentAddress, Status: b.Status,
	}
	if b.DateOfBirth != nil {
		in.DateOfBirth = &b.DateOfBirth.Time
	}
	if b.AdmissionDate != nil {
		in.AdmissionDate = &b.AdmissionDate.Time
	}
	return in
}

type guardianBody struct {
	FullName   string  `json:"full_name" validate:"required,max=150"`
	FullNameBn string  `json:"full_name_bn" validate:"max=150"`
	Phone      string  `json:"phone" validate:"required,max=20"`
	Email      *string `json:"email" validate:"omitempty,email,max=254"`
	Occupation string  `json:"occupation" validate:"max=100"`
	NID        string  `json:"nid" validate:"max=20"`
	Address    string  `json:"address" validate:"max=500"`
}

func (b guardianBody) input() GuardianInput {
	return GuardianInput{
		FullName: b.FullName, FullNameBn: b.FullNameBn, Phone: b.Phone, Email: b.Email,
		Occupation: b.Occupation, NID: b.NID, Address: b.Address,
	}
}

// guardianLinkBody links an existing guardian (guardian_id) or creates one (guardian).
type guardianLinkBody struct {
	GuardianID *string       `json:"guardian_id" validate:"omitempty,uuid"`
	Guardian   *guardianBody `json:"guardian"`
	Relation   string        `json:"relation" validate:"required"`
	IsPrimary  bool          `json:"is_primary"`
}

func (b guardianLinkBody) link() GuardianLink {
	l := GuardianLink{Relation: b.Relation, IsPrimary: b.IsPrimary}
	if b.GuardianID != nil {
		id := uuid.MustParse(*b.GuardianID) // validated by the uuid tag
		l.GuardianID = &id
	}
	if b.Guardian != nil {
		in := b.Guardian.input()
		l.New = &in
	}
	return l
}

type placementBody struct {
	AcademicYearID *string `json:"academic_year_id" validate:"omitempty,uuid"`
	ClassID        string  `json:"class_id" validate:"required,uuid"`
	SectionID      string  `json:"section_id" validate:"required,uuid"`
	Roll           int     `json:"roll" validate:"required,gte=1,lte=9999"`
}

func (b placementBody) placement() Placement {
	p := Placement{ClassID: uuid.MustParse(b.ClassID), SectionID: uuid.MustParse(b.SectionID), Roll: b.Roll}
	if b.AcademicYearID != nil {
		id := uuid.MustParse(*b.AcademicYearID)
		p.AcademicYearID = &id
	}
	return p
}

type admissionRequest struct {
	StudentCode string             `json:"student_code" validate:"max=30"`
	Student     studentBody        `json:"student" validate:"required"`
	Guardians   []guardianLinkBody `json:"guardians" validate:"required,min=1,max=4,dive"`
	Enrollment  placementBody      `json:"enrollment" validate:"required"`
}

func (r admissionRequest) input() AdmissionInput {
	links := make([]GuardianLink, len(r.Guardians))
	for i, g := range r.Guardians {
		links[i] = g.link()
	}
	return AdmissionInput{StudentCode: r.StudentCode, Student: r.Student.input(), Guardians: links, Placement: r.Enrollment.placement()}
}

type placementUpdateRequest struct {
	SectionID string `json:"section_id" validate:"required,uuid"`
	Roll      int    `json:"roll" validate:"required,gte=1,lte=9999"`
}

type promotionItemBody struct {
	EnrollmentID string `json:"enrollment_id" validate:"required,uuid"`
	Roll         *int   `json:"roll" validate:"omitempty,gte=1,lte=9999"`
}

type promotionRequest struct {
	ToAcademicYearID string              `json:"to_academic_year_id" validate:"required,uuid"`
	ToClassID        *string             `json:"to_class_id" validate:"omitempty,uuid"`
	ToSectionID      string              `json:"to_section_id" validate:"required,uuid"`
	RollMode         string              `json:"roll_mode" validate:"required,oneof=keep sequential manual"`
	Items            []promotionItemBody `json:"items" validate:"required,min=1,max=500,dive"`
}

func (r promotionRequest) input() PromotionInput {
	in := PromotionInput{
		ToAcademicYearID: uuid.MustParse(r.ToAcademicYearID),
		ToSectionID:      uuid.MustParse(r.ToSectionID),
		RollMode:         r.RollMode,
		Items:            make([]PromotionItem, len(r.Items)),
	}
	if r.ToClassID != nil {
		id := uuid.MustParse(*r.ToClassID)
		in.ToClassID = &id
	}
	for i, it := range r.Items {
		in.Items[i] = PromotionItem{EnrollmentID: uuid.MustParse(it.EnrollmentID), Roll: it.Roll}
	}
	return in
}

// --------------------------------------------------------------- responses

type studentResponse struct {
	ID                  uuid.UUID   `json:"id"`
	StudentCode         string      `json:"student_code"`
	FullName            string      `json:"full_name"`
	FullNameBn          string      `json:"full_name_bn"`
	DateOfBirth         *httpx.Date `json:"date_of_birth"`
	Gender              string      `json:"gender"`
	BloodGroup          string      `json:"blood_group"`
	Religion            string      `json:"religion"`
	BirthRegistrationNo string      `json:"birth_registration_no"`
	Phone               string      `json:"phone"`
	Email               *string     `json:"email"`
	PresentAddress      string      `json:"present_address"`
	PermanentAddress    string      `json:"permanent_address"`
	AdmissionDate       httpx.Date  `json:"admission_date"`
	Status              string      `json:"status"`
	HasLogin            bool        `json:"has_login"`
	HasPhoto            bool        `json:"has_photo"`
	CreatedAt           time.Time   `json:"created_at"`
	UpdatedAt           time.Time   `json:"updated_at"`
}

func toStudentResponse(s Student) studentResponse {
	r := studentResponse{
		ID: s.ID, StudentCode: s.StudentCode, FullName: s.FullName, FullNameBn: s.FullNameBn,
		Gender: s.Gender, BloodGroup: s.BloodGroup, Religion: s.Religion, BirthRegistrationNo: s.BirthRegistrationNo,
		Phone: s.Phone, Email: s.Email, PresentAddress: s.PresentAddress, PermanentAddress: s.PermanentAddress,
		AdmissionDate: httpx.NewDate(s.AdmissionDate), Status: s.Status, CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
		HasLogin: s.UserID != nil, HasPhoto: s.PhotoKey != nil,
	}
	if s.DateOfBirth != nil {
		d := httpx.NewDate(*s.DateOfBirth)
		r.DateOfBirth = &d
	}
	return r
}

type enrollmentResponse struct {
	ID               uuid.UUID  `json:"id"`
	StudentID        uuid.UUID  `json:"student_id"`
	AcademicYearID   uuid.UUID  `json:"academic_year_id"`
	AcademicYearName string     `json:"academic_year_name"`
	ClassID          uuid.UUID  `json:"class_id"`
	ClassName        string     `json:"class_name"`
	SectionID        uuid.UUID  `json:"section_id"`
	SectionName      string     `json:"section_name"`
	Roll             int        `json:"roll"`
	Status           string     `json:"status"`
	PromotedFromID   *uuid.UUID `json:"promoted_from_id"`
}

func toEnrollmentResponse(e Enrollment) enrollmentResponse {
	return enrollmentResponse{
		ID: e.ID, StudentID: e.StudentID, AcademicYearID: e.AcademicYearID, AcademicYearName: e.AcademicYearName,
		ClassID: e.ClassID, ClassName: e.ClassName, SectionID: e.SectionID, SectionName: e.SectionName,
		Roll: e.Roll, Status: e.Status, PromotedFromID: e.PromotedFromID,
	}
}

// listItemResponse embeds studentResponse: Go flattens embedded struct
// fields into the same JSON object, so the row is {...student, "enrollment": {...}}.
type listItemResponse struct {
	studentResponse
	Enrollment enrollmentResponse `json:"enrollment"`
}

func toListItemResponse(it ListItem) listItemResponse {
	return listItemResponse{studentResponse: toStudentResponse(it.Student), Enrollment: toEnrollmentResponse(it.Enrollment)}
}

type guardianResponse struct {
	ID         uuid.UUID `json:"id"`
	FullName   string    `json:"full_name"`
	FullNameBn string    `json:"full_name_bn"`
	Phone      string    `json:"phone"`
	Email      *string   `json:"email"`
	Occupation string    `json:"occupation"`
	NID        string    `json:"nid"`
	Address    string    `json:"address"`
	HasLogin   bool      `json:"has_login"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

func toGuardianResponse(g Guardian) guardianResponse {
	return guardianResponse{
		ID: g.ID, FullName: g.FullName, FullNameBn: g.FullNameBn, Phone: g.Phone, Email: g.Email,
		Occupation: g.Occupation, NID: g.NID, Address: g.Address, HasLogin: g.UserID != nil, CreatedAt: g.CreatedAt, UpdatedAt: g.UpdatedAt,
	}
}

type linkedGuardianResponse struct {
	guardianResponse
	Relation  string `json:"relation"`
	IsPrimary bool   `json:"is_primary"`
}

func toLinkedGuardianResponse(g LinkedGuardian) linkedGuardianResponse {
	return linkedGuardianResponse{guardianResponse: toGuardianResponse(g.Guardian), Relation: g.Relation, IsPrimary: g.IsPrimary}
}

type linkedGuardiansResponse struct {
	Data []linkedGuardianResponse `json:"data"`
}

type linkedStudentResponse struct {
	ID          uuid.UUID `json:"id"`
	StudentCode string    `json:"student_code"`
	FullName    string    `json:"full_name"`
	FullNameBn  string    `json:"full_name_bn"`
	Relation    string    `json:"relation"`
	IsPrimary   bool      `json:"is_primary"`
}

type guardianDetailResponse struct {
	guardianResponse
	Students []linkedStudentResponse `json:"students"`
}

type documentResponse struct {
	ID          uuid.UUID `json:"id"`
	Kind        string    `json:"kind"`
	FileName    string    `json:"file_name"`
	ContentType string    `json:"content_type"`
	SizeBytes   int64     `json:"size_bytes"`
	CreatedAt   time.Time `json:"created_at"`
}

func toDocumentResponse(d Document) documentResponse {
	return documentResponse{ID: d.ID, Kind: d.Kind, FileName: d.FileName, ContentType: d.ContentType, SizeBytes: d.SizeBytes, CreatedAt: d.CreatedAt}
}

type profileResponse struct {
	studentResponse
	Guardians   []linkedGuardianResponse `json:"guardians"`
	Enrollments []enrollmentResponse     `json:"enrollments"`
	Documents   []documentResponse       `json:"documents"`
}

func toProfileResponse(p Profile) profileResponse {
	return profileResponse{
		studentResponse: toStudentResponse(p.Student),
		Guardians:       mapSlice(p.Guardians, toLinkedGuardianResponse),
		Enrollments:     mapSlice(p.Enrollments, toEnrollmentResponse),
		Documents:       mapSlice(p.Documents, toDocumentResponse),
	}
}

type enrollmentsResponse struct {
	Data []enrollmentResponse `json:"data"`
}

type importResultResponse struct {
	TotalRows int        `json:"total_rows"`
	ValidRows int        `json:"valid_rows"`
	Created   int        `json:"created"`
	DryRun    bool       `json:"dry_run"`
	Errors    []RowError `json:"errors"`
}

func toImportResultResponse(r ImportResult) importResultResponse {
	errs := r.Errors
	if errs == nil {
		errs = []RowError{}
	}
	return importResultResponse{TotalRows: r.TotalRows, ValidRows: r.ValidRows, Created: r.Created, DryRun: r.DryRun, Errors: errs}
}

func mapSlice[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, v := range in {
		out[i] = f(v)
	}
	return out
}
