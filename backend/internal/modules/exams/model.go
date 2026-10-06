// Package exams owns exams, marks entry and published results. Grades are
// always computed by the pure gpa package; results are cached at publish
// time so marksheets and merit lists are fast and stable.
package exams

import (
	"time"

	"github.com/google/uuid"
)

// Exam statuses. Publishing locks marks; unlocking (audited) reopens them.
const (
	StatusDraft     = "draft"
	StatusPublished = "published"
)

// Permissions (seeded by migration 000009).
const (
	PermRead    = "exams:read"
	PermWrite   = "exams:write"
	PermMarks   = "marks:write"
	PermPublish = "exams:publish"
)

// Scheme is the full and pass marks of one part. Full == 0: no such part.
type Scheme struct {
	Full int
	Pass int
}

// ExamSubject is a subject as examined in one exam.
type ExamSubject struct {
	ID           uuid.UUID
	SubjectID    uuid.UUID
	Code         string
	Name         string
	NameBn       string
	ExamDate     *time.Time
	IsOptional   bool
	DisplayOrder int
	CQ           Scheme
	MCQ          Scheme
	Practical    Scheme
}

// FullMarks is the subject's total full marks in this exam.
func (s ExamSubject) FullMarks() int { return s.CQ.Full + s.MCQ.Full + s.Practical.Full }

// Exam is one exam of one class in one academic year.
type Exam struct {
	ID             uuid.UUID
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	ClassName      string
	Name           string
	StartDate      *time.Time
	EndDate        *time.Time
	Status         string
	PublishedAt    *time.Time
	Subjects       []ExamSubject
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// MarkRow is one student's marks in a grid. Nil parts are not entered yet.
type MarkRow struct {
	EnrollmentID uuid.UUID
	StudentCode  string
	FullName     string
	FullNameBn   string
	Roll         int
	CQ           *int
	MCQ          *int
	Practical    *int
	IsAbsent     bool
	Entered      bool
}

// MarksGrid is the marks of one subject for one section.
type MarksGrid struct {
	Exam        Exam
	Subject     ExamSubject
	SectionID   uuid.UUID
	SectionName string
	Editable    bool
	Rows        []MarkRow
}

// ---- inputs

// ExamInput creates or updates an exam.
type ExamInput struct {
	ClassID        uuid.UUID  // create only
	AcademicYearID *uuid.UUID // create only; nil = active year
	Name           string
	StartDate      *time.Time
	EndDate        *time.Time
}

// ExamSubjectInput changes an exam subject's date and marks scheme.
type ExamSubjectInput struct {
	ExamDate  *time.Time
	CQ        Scheme
	MCQ       Scheme
	Practical Scheme
}

// MarkInput is one student's marks in a save request.
type MarkInput struct {
	EnrollmentID uuid.UUID
	CQ           *int
	MCQ          *int
	Practical    *int
	IsAbsent     bool
}
