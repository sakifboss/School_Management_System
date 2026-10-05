// Package academics owns the academic structure of a school: academic years,
// classes, sections, subjects and which subjects each class studies.
// Other modules use it only through the exported Service interface.
package academics

import (
	"time"

	"github.com/google/uuid"
)

// AcademicYear is one school year, e.g. "2026". At most one is active.
type AcademicYear struct {
	ID        uuid.UUID
	Name      string
	StartDate time.Time
	EndDate   time.Time
	IsActive  bool
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Class is a grade such as "Class 6". NumericLevel orders classes and defines
// the promotion path (Play = -2, Nursery = -1, KG = 0, Class 1 = 1, ...).
type Class struct {
	ID           uuid.UUID
	Name         string
	NumericLevel int
	Sections     []Section
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

// Section is a division of a class ("A", "B").
type Section struct {
	ID        uuid.UUID
	ClassID   uuid.UUID
	Name      string
	Capacity  *int
	CreatedAt time.Time
	UpdatedAt time.Time
}

// MarkPart is one examinable part of a subject (CQ, MCQ or practical).
// A part the subject does not have is {0, 0}.
type MarkPart struct {
	FullMarks int
	PassMarks int
}

// Subject is something taught and examined, with Bangladeshi part-wise marks.
type Subject struct {
	ID        uuid.UUID
	Code      string
	Name      string
	NameBn    string
	CQ        MarkPart
	MCQ       MarkPart
	Practical MarkPart
	CreatedAt time.Time
	UpdatedAt time.Time
}

// TotalFullMarks is the sum of all parts.
func (s Subject) TotalFullMarks() int {
	return s.CQ.FullMarks + s.MCQ.FullMarks + s.Practical.FullMarks
}

// ClassSubject is a subject as studied in a particular class.
type ClassSubject struct {
	Subject      Subject
	IsOptional   bool // the optional "4th subject"
	DisplayOrder int
}

// ---- inputs

// AcademicYearInput creates or replaces an academic year.
type AcademicYearInput struct {
	Name      string
	StartDate time.Time
	EndDate   time.Time
}

// ClassInput creates or replaces a class.
type ClassInput struct {
	Name         string
	NumericLevel int
}

// SectionInput creates or replaces a section.
type SectionInput struct {
	Name     string
	Capacity *int
}

// SubjectInput creates or replaces a subject.
type SubjectInput struct {
	Code      string
	Name      string
	NameBn    string
	CQ        MarkPart
	MCQ       MarkPart
	Practical MarkPart
}

// ClassSubjectInput is one entry of a class's subject list.
type ClassSubjectInput struct {
	SubjectID  uuid.UUID
	IsOptional bool
}
