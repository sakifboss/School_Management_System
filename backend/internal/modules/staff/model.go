// Package staff owns staff records, teacher-subject assignments and class
// teachers. It also answers "which sections may the current user work with?"
// (SectionScope), which other modules use to restrict teachers to their own
// sections.
package staff

import (
	"time"

	"github.com/google/uuid"
)

// Staff types.
const (
	TypeTeacher    = "teacher"
	TypeAdmin      = "admin"
	TypeAccountant = "accountant"
	TypeLibrarian  = "librarian"
	TypeSupport    = "support"
)

// Staff statuses.
const (
	StatusActive   = "active"
	StatusOnLeave  = "on_leave"
	StatusResigned = "resigned"
	StatusRetired  = "retired"
)

// PermAllSections lifts the "own sections only" restriction.
const PermAllSections = "sections:all"

// Staff is an employee of the school.
type Staff struct {
	ID            uuid.UUID
	UserID        *uuid.UUID // login account, if any
	EmployeeCode  string
	FullName      string
	FullNameBn    string
	StaffType     string
	Designation   string
	Gender        string
	Phone         string
	Email         *string
	DateOfBirth   *time.Time
	JoiningDate   *time.Time
	NID           string
	Qualification string
	Address       string
	Status        string
	PhotoKey      *string // storage key of the photo; nil = none
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

// Assignment says a teacher teaches a subject to a section in a year.
type Assignment struct {
	ID             uuid.UUID
	StaffID        uuid.UUID
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	SectionID      uuid.UUID
	SubjectID      uuid.UUID

	// Display names, resolved for convenience.
	StaffName   string
	ClassName   string
	SectionName string
	SubjectCode string
	SubjectName string
}

// ClassTeacher is the class teacher of a section for a year.
type ClassTeacher struct {
	ID             uuid.UUID
	StaffID        uuid.UUID
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	SectionID      uuid.UUID

	StaffName   string
	ClassName   string
	SectionName string
}

// Profile is a staff member with their current-year duties.
type Profile struct {
	Staff
	Assignments    []Assignment
	ClassTeacherOf []ClassTeacher
}

// ---- inputs

// StaffInput creates or replaces a staff record.
type StaffInput struct {
	EmployeeCode  string
	FullName      string
	FullNameBn    string
	StaffType     string
	Designation   string
	Gender        string
	Phone         string
	Email         *string
	DateOfBirth   *time.Time
	JoiningDate   *time.Time
	NID           string
	Qualification string
	Address       string
	Status        string     // update only; defaults to active
	UserID        *uuid.UUID // create only: link an existing login
}

// StaffFilter filters the staff list.
type StaffFilter struct {
	StaffType string
	Status    string
	Search    string
}

// AccountInput creates a login for a staff member.
type AccountInput struct {
	Email    string
	Password string
}

// AssignmentInput assigns a teacher to a subject in a section.
type AssignmentInput struct {
	StaffID        uuid.UUID
	SectionID      uuid.UUID
	SubjectID      uuid.UUID
	AcademicYearID *uuid.UUID // nil = active year
}

// AssignmentFilter filters assignments.
type AssignmentFilter struct {
	AcademicYearID *uuid.UUID // nil = active year
	StaffID        *uuid.UUID
	ClassID        *uuid.UUID
	SectionID      *uuid.UUID
}

// SectionSubjectTeacher is one cell of a section's subject->teacher matrix.
// A nil StaffID leaves the subject unassigned.
type SectionSubjectTeacher struct {
	SubjectID uuid.UUID
	StaffID   *uuid.UUID
}
