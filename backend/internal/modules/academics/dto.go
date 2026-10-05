package academics

import (
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// ---- requests

type academicYearRequest struct {
	Name      string     `json:"name" validate:"required,max=50"`
	StartDate httpx.Date `json:"start_date" validate:"required"`
	EndDate   httpx.Date `json:"end_date" validate:"required"`
}

func (r academicYearRequest) input() AcademicYearInput {
	return AcademicYearInput{Name: r.Name, StartDate: r.StartDate.Time, EndDate: r.EndDate.Time}
}

type classRequest struct {
	Name string `json:"name" validate:"required,max=50"`
	// Pointer so 0 (KG) is distinguishable from "missing".
	NumericLevel *int `json:"numeric_level" validate:"required,gte=-5,lte=20"`
}

func (r classRequest) input() ClassInput {
	return ClassInput{Name: r.Name, NumericLevel: *r.NumericLevel}
}

type sectionRequest struct {
	Name     string `json:"name" validate:"required,max=30"`
	Capacity *int   `json:"capacity" validate:"omitempty,gte=1,lte=500"`
}

func (r sectionRequest) input() SectionInput { return SectionInput{Name: r.Name, Capacity: r.Capacity} }

type subjectRequest struct {
	Code               string `json:"code" validate:"required,max=20"`
	Name               string `json:"name" validate:"required,max=100"`
	NameBn             string `json:"name_bn" validate:"max=100"`
	CQFullMarks        int    `json:"cq_full_marks" validate:"gte=0,lte=1000"`
	CQPassMarks        int    `json:"cq_pass_marks" validate:"gte=0,lte=1000"`
	MCQFullMarks       int    `json:"mcq_full_marks" validate:"gte=0,lte=1000"`
	MCQPassMarks       int    `json:"mcq_pass_marks" validate:"gte=0,lte=1000"`
	PracticalFullMarks int    `json:"practical_full_marks" validate:"gte=0,lte=1000"`
	PracticalPassMarks int    `json:"practical_pass_marks" validate:"gte=0,lte=1000"`
}

func (r subjectRequest) input() SubjectInput {
	return SubjectInput{
		Code: r.Code, Name: r.Name, NameBn: r.NameBn,
		CQ:        MarkPart{r.CQFullMarks, r.CQPassMarks},
		MCQ:       MarkPart{r.MCQFullMarks, r.MCQPassMarks},
		Practical: MarkPart{r.PracticalFullMarks, r.PracticalPassMarks},
	}
}

type classSubjectItem struct {
	SubjectID  string `json:"subject_id" validate:"required,uuid"`
	IsOptional bool   `json:"is_optional"`
}

type classSubjectsRequest struct {
	// May be empty to clear the list; "dive" validates every element.
	Subjects []classSubjectItem `json:"subjects" validate:"max=50,dive"`
}

func (r classSubjectsRequest) input() []ClassSubjectInput {
	out := make([]ClassSubjectInput, len(r.Subjects))
	for i, s := range r.Subjects {
		out[i] = ClassSubjectInput{SubjectID: uuid.MustParse(s.SubjectID), IsOptional: s.IsOptional} // validated above
	}
	return out
}

// ---- responses

type academicYearResponse struct {
	ID        uuid.UUID  `json:"id"`
	Name      string     `json:"name"`
	StartDate httpx.Date `json:"start_date"`
	EndDate   httpx.Date `json:"end_date"`
	IsActive  bool       `json:"is_active"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

func toYearResponse(y AcademicYear) academicYearResponse {
	return academicYearResponse{
		ID: y.ID, Name: y.Name, StartDate: httpx.NewDate(y.StartDate), EndDate: httpx.NewDate(y.EndDate),
		IsActive: y.IsActive, CreatedAt: y.CreatedAt, UpdatedAt: y.UpdatedAt,
	}
}

type sectionResponse struct {
	ID        uuid.UUID `json:"id"`
	ClassID   uuid.UUID `json:"class_id"`
	Name      string    `json:"name"`
	Capacity  *int      `json:"capacity"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toSectionResponse(s Section) sectionResponse {
	return sectionResponse{ID: s.ID, ClassID: s.ClassID, Name: s.Name, Capacity: s.Capacity, CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt}
}

type classResponse struct {
	ID           uuid.UUID         `json:"id"`
	Name         string            `json:"name"`
	NumericLevel int               `json:"numeric_level"`
	Sections     []sectionResponse `json:"sections"`
	CreatedAt    time.Time         `json:"created_at"`
	UpdatedAt    time.Time         `json:"updated_at"`
}

func toClassResponse(c Class) classResponse {
	secs := make([]sectionResponse, len(c.Sections))
	for i, s := range c.Sections {
		secs[i] = toSectionResponse(s)
	}
	return classResponse{ID: c.ID, Name: c.Name, NumericLevel: c.NumericLevel, Sections: secs, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt}
}

type subjectResponse struct {
	ID                 uuid.UUID `json:"id"`
	Code               string    `json:"code"`
	Name               string    `json:"name"`
	NameBn             string    `json:"name_bn"`
	CQFullMarks        int       `json:"cq_full_marks"`
	CQPassMarks        int       `json:"cq_pass_marks"`
	MCQFullMarks       int       `json:"mcq_full_marks"`
	MCQPassMarks       int       `json:"mcq_pass_marks"`
	PracticalFullMarks int       `json:"practical_full_marks"`
	PracticalPassMarks int       `json:"practical_pass_marks"`
	TotalFullMarks     int       `json:"total_full_marks"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

func toSubjectResponse(s Subject) subjectResponse {
	return subjectResponse{
		ID: s.ID, Code: s.Code, Name: s.Name, NameBn: s.NameBn,
		CQFullMarks: s.CQ.FullMarks, CQPassMarks: s.CQ.PassMarks,
		MCQFullMarks: s.MCQ.FullMarks, MCQPassMarks: s.MCQ.PassMarks,
		PracticalFullMarks: s.Practical.FullMarks, PracticalPassMarks: s.Practical.PassMarks,
		TotalFullMarks: s.TotalFullMarks(), CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
}

type classSubjectResponse struct {
	SubjectID          uuid.UUID `json:"subject_id"`
	Code               string    `json:"code"`
	Name               string    `json:"name"`
	NameBn             string    `json:"name_bn"`
	IsOptional         bool      `json:"is_optional"`
	DisplayOrder       int       `json:"display_order"`
	CQFullMarks        int       `json:"cq_full_marks"`
	CQPassMarks        int       `json:"cq_pass_marks"`
	MCQFullMarks       int       `json:"mcq_full_marks"`
	MCQPassMarks       int       `json:"mcq_pass_marks"`
	PracticalFullMarks int       `json:"practical_full_marks"`
	PracticalPassMarks int       `json:"practical_pass_marks"`
	TotalFullMarks     int       `json:"total_full_marks"`
}

type classSubjectsResponse struct {
	Data []classSubjectResponse `json:"data"`
}

func toClassSubjectsResponse(list []ClassSubject) classSubjectsResponse {
	out := make([]classSubjectResponse, len(list))
	for i, cs := range list {
		s := cs.Subject
		out[i] = classSubjectResponse{
			SubjectID: s.ID, Code: s.Code, Name: s.Name, NameBn: s.NameBn,
			IsOptional: cs.IsOptional, DisplayOrder: cs.DisplayOrder,
			CQFullMarks: s.CQ.FullMarks, CQPassMarks: s.CQ.PassMarks,
			MCQFullMarks: s.MCQ.FullMarks, MCQPassMarks: s.MCQ.PassMarks,
			PracticalFullMarks: s.Practical.FullMarks, PracticalPassMarks: s.Practical.PassMarks,
			TotalFullMarks: s.TotalFullMarks(),
		}
	}
	return classSubjectsResponse{Data: out}
}

type sectionsResponse struct {
	Data []sectionResponse `json:"data"`
}

// mapSlice converts a slice with f. Generic helper used for list responses.
func mapSlice[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, v := range in {
		out[i] = f(v)
	}
	return out
}
