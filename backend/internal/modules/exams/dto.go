package exams

import (
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/gpa"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// ---------------------------------------------------------------- requests

type createExamRequest struct {
	ClassID        string      `json:"class_id" validate:"required,uuid"`
	AcademicYearID *string     `json:"academic_year_id" validate:"omitempty,uuid"`
	Name           string      `json:"name" validate:"required,max=100"`
	StartDate      *httpx.Date `json:"start_date"`
	EndDate        *httpx.Date `json:"end_date"`
}

type updateExamRequest struct {
	Name      string      `json:"name" validate:"required,max=100"`
	StartDate *httpx.Date `json:"start_date"`
	EndDate   *httpx.Date `json:"end_date"`
}

type examSubjectRequest struct {
	ExamDate           *httpx.Date `json:"exam_date"`
	CQFullMarks        int         `json:"cq_full_marks" validate:"gte=0,lte=1000"`
	CQPassMarks        int         `json:"cq_pass_marks" validate:"gte=0,lte=1000"`
	MCQFullMarks       int         `json:"mcq_full_marks" validate:"gte=0,lte=1000"`
	MCQPassMarks       int         `json:"mcq_pass_marks" validate:"gte=0,lte=1000"`
	PracticalFullMarks int         `json:"practical_full_marks" validate:"gte=0,lte=1000"`
	PracticalPassMarks int         `json:"practical_pass_marks" validate:"gte=0,lte=1000"`
}

type markRowBody struct {
	EnrollmentID string `json:"enrollment_id" validate:"required,uuid"`
	CQ           *int   `json:"cq"`
	MCQ          *int   `json:"mcq"`
	Practical    *int   `json:"practical"`
	IsAbsent     bool   `json:"is_absent"`
}

type saveMarksRequest struct {
	ExamSubjectID string        `json:"exam_subject_id" validate:"required,uuid"`
	SectionID     string        `json:"section_id" validate:"required,uuid"`
	Rows          []markRowBody `json:"rows" validate:"required,min=1,max=300,dive"`
}

type publishRequest struct {
	AllowMissing bool `json:"allow_missing"`
}

type unlockRequest struct {
	Reason string `json:"reason" validate:"required,max=500"`
}

func optDate(d *httpx.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

func toOptDate(t *time.Time) *httpx.Date {
	if t == nil {
		return nil
	}
	d := httpx.NewDate(*t)
	return &d
}

// --------------------------------------------------------------- responses

type examSubjectResponse struct {
	ID                 uuid.UUID   `json:"id"`
	SubjectID          uuid.UUID   `json:"subject_id"`
	Code               string      `json:"code"`
	Name               string      `json:"name"`
	NameBn             string      `json:"name_bn"`
	ExamDate           *httpx.Date `json:"exam_date"`
	IsOptional         bool        `json:"is_optional"`
	CQFullMarks        int         `json:"cq_full_marks"`
	CQPassMarks        int         `json:"cq_pass_marks"`
	MCQFullMarks       int         `json:"mcq_full_marks"`
	MCQPassMarks       int         `json:"mcq_pass_marks"`
	PracticalFullMarks int         `json:"practical_full_marks"`
	PracticalPassMarks int         `json:"practical_pass_marks"`
	TotalFullMarks     int         `json:"total_full_marks"`
}

func toExamSubjectResponse(s ExamSubject) examSubjectResponse {
	return examSubjectResponse{
		ID: s.ID, SubjectID: s.SubjectID, Code: s.Code, Name: s.Name, NameBn: s.NameBn,
		ExamDate: toOptDate(s.ExamDate), IsOptional: s.IsOptional,
		CQFullMarks: s.CQ.Full, CQPassMarks: s.CQ.Pass, MCQFullMarks: s.MCQ.Full, MCQPassMarks: s.MCQ.Pass,
		PracticalFullMarks: s.Practical.Full, PracticalPassMarks: s.Practical.Pass, TotalFullMarks: s.FullMarks(),
	}
}

type examResponse struct {
	ID             uuid.UUID             `json:"id"`
	AcademicYearID uuid.UUID             `json:"academic_year_id"`
	ClassID        uuid.UUID             `json:"class_id"`
	ClassName      string                `json:"class_name"`
	Name           string                `json:"name"`
	StartDate      *httpx.Date           `json:"start_date"`
	EndDate        *httpx.Date           `json:"end_date"`
	Status         string                `json:"status"`
	PublishedAt    *time.Time            `json:"published_at"`
	Subjects       []examSubjectResponse `json:"subjects"`
	CreatedAt      time.Time             `json:"created_at"`
	UpdatedAt      time.Time             `json:"updated_at"`
}

func toExamResponse(e Exam) examResponse {
	return examResponse{
		ID: e.ID, AcademicYearID: e.AcademicYearID, ClassID: e.ClassID, ClassName: e.ClassName, Name: e.Name,
		StartDate: toOptDate(e.StartDate), EndDate: toOptDate(e.EndDate), Status: e.Status, PublishedAt: e.PublishedAt,
		Subjects: mapSlice(e.Subjects, toExamSubjectResponse), CreatedAt: e.CreatedAt, UpdatedAt: e.UpdatedAt,
	}
}

type markRowResponse struct {
	EnrollmentID uuid.UUID `json:"enrollment_id"`
	StudentCode  string    `json:"student_code"`
	FullName     string    `json:"full_name"`
	FullNameBn   string    `json:"full_name_bn"`
	Roll         int       `json:"roll"`
	CQ           *int      `json:"cq"`
	MCQ          *int      `json:"mcq"`
	Practical    *int      `json:"practical"`
	IsAbsent     bool      `json:"is_absent"`
	Entered      bool      `json:"entered"`
}

type marksGridResponse struct {
	ExamID      uuid.UUID           `json:"exam_id"`
	ExamStatus  string              `json:"exam_status"`
	Subject     examSubjectResponse `json:"subject"`
	SectionID   uuid.UUID           `json:"section_id"`
	SectionName string              `json:"section_name"`
	Editable    bool                `json:"editable"`
	Rows        []markRowResponse   `json:"rows"`
}

func toMarksGridResponse(g MarksGrid) marksGridResponse {
	out := marksGridResponse{
		ExamID: g.Exam.ID, ExamStatus: g.Exam.Status, Subject: toExamSubjectResponse(g.Subject),
		SectionID: g.SectionID, SectionName: g.SectionName, Editable: g.Editable, Rows: make([]markRowResponse, len(g.Rows)),
	}
	for i, r := range g.Rows {
		out.Rows[i] = markRowResponse{
			EnrollmentID: r.EnrollmentID, StudentCode: r.StudentCode, FullName: r.FullName, FullNameBn: r.FullNameBn,
			Roll: r.Roll, CQ: r.CQ, MCQ: r.MCQ, Practical: r.Practical, IsAbsent: r.IsAbsent, Entered: r.Entered,
		}
	}
	return out
}

type publishResponse struct {
	Exam     examResponse `json:"exam"`
	Students int          `json:"students"`
	Passed   int          `json:"passed"`
	Failed   int          `json:"failed"`
}

type resultRowResponse struct {
	EnrollmentID   uuid.UUID `json:"enrollment_id"`
	StudentCode    string    `json:"student_code"`
	FullName       string    `json:"full_name"`
	FullNameBn     string    `json:"full_name_bn"`
	Roll           int       `json:"roll"`
	TotalMarks     int       `json:"total_marks"`
	FullMarks      int       `json:"full_marks"`
	GPA            string    `json:"gpa"`
	Letter         string    `json:"letter_grade"`
	Passed         bool      `json:"passed"`
	FailedSubjects int       `json:"failed_subjects"`
	MeritPosition  *int      `json:"merit_position"`
}

type sectionResultsResponse struct {
	ExamID      uuid.UUID           `json:"exam_id"`
	ExamName    string              `json:"exam_name"`
	SectionID   uuid.UUID           `json:"section_id"`
	SectionName string              `json:"section_name"`
	Passed      int                 `json:"passed"`
	Failed      int                 `json:"failed"`
	GoldenAPlus int                 `json:"golden_a_plus"`
	Data        []resultRowResponse `json:"data"`
}

func toSectionResultsResponse(r SectionResults) sectionResultsResponse {
	out := sectionResultsResponse{
		ExamID: r.Exam.ID, ExamName: r.Exam.Name, SectionID: r.SectionID, SectionName: r.SectionName,
		Passed: r.Passed, Failed: r.Failed, GoldenAPlus: r.GoldenAPlus, Data: make([]resultRowResponse, len(r.Rows)),
	}
	for i, row := range r.Rows {
		out.Data[i] = resultRowResponse{
			EnrollmentID: row.EnrollmentID, StudentCode: row.StudentCode, FullName: row.FullName, FullNameBn: row.FullNameBn,
			Roll: row.Roll, TotalMarks: row.TotalMarks, FullMarks: row.FullMarks, GPA: gpa.GPAString(row.GPA),
			Letter: row.Letter, Passed: row.Passed, FailedSubjects: row.FailedSubjects, MeritPosition: row.MeritPosition,
		}
	}
	return out
}

type marksheetSubjectResponse struct {
	SubjectID     uuid.UUID `json:"subject_id"`
	Code          string    `json:"code"`
	Name          string    `json:"name"`
	NameBn        string    `json:"name_bn"`
	Optional      bool      `json:"optional"`
	Absent        bool      `json:"absent"`
	CQ            *int      `json:"cq"`
	MCQ           *int      `json:"mcq"`
	Practical     *int      `json:"practical"`
	CQFull        int       `json:"cq_full"`
	MCQFull       int       `json:"mcq_full"`
	PracticalFull int       `json:"practical_full"`
	Obtained      int       `json:"obtained"`
	Full          int       `json:"full"`
	GradePoint    string    `json:"grade_point"`
	Letter        string    `json:"letter_grade"`
	Failed        bool      `json:"failed"`
	FailedParts   []string  `json:"failed_parts"`
}

// MarksheetResponse is one student's published result (exported for the Parents panel).
type MarksheetResponse struct {
	ExamID         uuid.UUID                  `json:"exam_id"`
	ExamName       string                     `json:"exam_name"`
	EnrollmentID   uuid.UUID                  `json:"enrollment_id"`
	StudentCode    string                     `json:"student_code"`
	FullName       string                     `json:"full_name"`
	FullNameBn     string                     `json:"full_name_bn"`
	Roll           int                        `json:"roll"`
	ClassName      string                     `json:"class_name"`
	SectionName    string                     `json:"section_name"`
	TotalMarks     int                        `json:"total_marks"`
	FullMarks      int                        `json:"full_marks"`
	GPA            string                     `json:"gpa"`
	Letter         string                     `json:"letter_grade"`
	Passed         bool                       `json:"passed"`
	FailedSubjects int                        `json:"failed_subjects"`
	MeritPosition  *int                       `json:"merit_position"`
	SectionSize    int                        `json:"section_size"`
	Subjects       []marksheetSubjectResponse `json:"subjects"`
}

// ToMarksheetResponse maps a marksheet to its JSON form.
func ToMarksheetResponse(m Marksheet) MarksheetResponse {
	out := MarksheetResponse{
		ExamID: m.Exam.ID, ExamName: m.Exam.Name, EnrollmentID: m.EnrollmentID, StudentCode: m.StudentCode,
		FullName: m.FullName, FullNameBn: m.FullNameBn, Roll: m.Roll, ClassName: m.ClassName, SectionName: m.SectionName,
		TotalMarks: m.TotalMarks, FullMarks: m.FullMarks, GPA: gpa.GPAString(m.GPA), Letter: m.Letter, Passed: m.Passed,
		FailedSubjects: m.FailedSubjects, MeritPosition: m.MeritPosition, SectionSize: m.SectionSize,
		Subjects: make([]marksheetSubjectResponse, len(m.Subjects)),
	}
	for i, s := range m.Subjects {
		out.Subjects[i] = marksheetSubjectResponse{
			SubjectID: s.SubjectID, Code: s.Code, Name: s.Name, NameBn: s.NameBn, Optional: s.Optional, Absent: s.Absent,
			CQ: s.CQ, MCQ: s.MCQ, Practical: s.Practical, CQFull: s.CQFull, MCQFull: s.MCQFull, PracticalFull: s.PracticalFull,
			Obtained: s.Obtained, Full: s.Full, GradePoint: gpa.GPAString(s.GradePoint), Letter: s.Letter,
			Failed: s.Failed, FailedParts: s.FailedParts,
		}
	}
	return out
}

// ResultSummaryResponse is one published exam in a student's result list.
type ResultSummaryResponse struct {
	ExamID        uuid.UUID  `json:"exam_id"`
	ExamName      string     `json:"exam_name"`
	PublishedAt   *time.Time `json:"published_at"`
	TotalMarks    int        `json:"total_marks"`
	FullMarks     int        `json:"full_marks"`
	GPA           string     `json:"gpa"`
	Letter        string     `json:"letter_grade"`
	Passed        bool       `json:"passed"`
	MeritPosition *int       `json:"merit_position"`
}

// ToResultSummaryResponse maps a result summary to its JSON form.
func ToResultSummaryResponse(r ResultSummary) ResultSummaryResponse {
	return ResultSummaryResponse{
		ExamID: r.ExamID, ExamName: r.ExamName, PublishedAt: r.PublishedAt, TotalMarks: r.TotalMarks,
		FullMarks: r.FullMarks, GPA: gpa.GPAString(r.GPA), Letter: r.Letter, Passed: r.Passed, MeritPosition: r.MeritPosition,
	}
}

type listResponse[T any] struct {
	Data []T `json:"data"`
}

func mapSlice[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, v := range in {
		out[i] = f(v)
	}
	return out
}
