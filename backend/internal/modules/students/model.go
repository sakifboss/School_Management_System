// Package students owns students, guardians, enrollments and student
// documents. A student is linked to a class ONLY through an enrollment
// (student + academic year + class + section + roll); attendance, results and
// fees reference the enrollment, never the student directly.
package students

import (
	"time"

	"github.com/google/uuid"
)

// Student statuses.
const (
	StatusActive      = "active"
	StatusTransferred = "transferred"
	StatusGraduated   = "graduated"
	StatusDropped     = "dropped"
)

// Enrollment statuses.
const (
	EnrollmentActive   = "active"
	EnrollmentPromoted = "promoted"
)

// Student is a learner's personal record.
type Student struct {
	ID                  uuid.UUID
	StudentCode         string // admission number
	FullName            string
	FullNameBn          string
	DateOfBirth         *time.Time
	Gender              string
	BloodGroup          string
	Religion            string
	BirthRegistrationNo string
	Phone               string
	Email               *string
	PresentAddress      string
	PermanentAddress    string
	AdmissionDate       time.Time
	Status              string
	CreatedAt           time.Time
	UpdatedAt           time.Time
	UserID              *uuid.UUID // the student's login (student panel), if any
	PhotoKey            *string    // storage key of the photo, if any
}

// Guardian is a parent or other responsible adult.
type Guardian struct {
	ID         uuid.UUID
	FullName   string
	FullNameBn string
	Phone      string
	Email      *string
	Occupation string
	NID        string
	Address    string
	UserID     *uuid.UUID // the guardian's login (Parents panel), nil = none
	CreatedAt  time.Time
	UpdatedAt  time.Time
}

// LinkedGuardian is a guardian as seen from one student.
type LinkedGuardian struct {
	Guardian
	Relation  string
	IsPrimary bool
}

// LinkedStudent is a student as seen from one guardian.
type LinkedStudent struct {
	ID          uuid.UUID
	StudentCode string
	FullName    string
	FullNameBn  string
	Relation    string
	IsPrimary   bool
}

// Enrollment places a student in a class/section for one academic year.
type Enrollment struct {
	ID             uuid.UUID
	StudentID      uuid.UUID
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	SectionID      uuid.UUID
	Roll           int
	Status         string
	PromotedFromID *uuid.UUID
	CreatedAt      time.Time
	UpdatedAt      time.Time

	// Display names resolved through the academics service (not stored here).
	AcademicYearName string
	ClassName        string
	SectionName      string
}

// RosterEntry is one active enrollment of a section, for registers such as
// attendance and marks entry.
type RosterEntry struct {
	EnrollmentID uuid.UUID
	StudentID    uuid.UUID
	StudentCode  string
	FullName     string
	FullNameBn   string
	Roll         int
}

// EnrollmentInfo describes an enrollment with its student and class names.
type EnrollmentInfo struct {
	EnrollmentID   uuid.UUID
	StudentID      uuid.UUID
	StudentCode    string
	FullName       string
	FullNameBn     string
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	ClassName      string
	SectionID      uuid.UUID
	SectionName    string
	Roll           int
	Status         string
}

// Document is an uploaded file attached to a student.
type Document struct {
	ID          uuid.UUID
	StudentID   uuid.UUID
	Kind        string
	FileName    string
	ContentType string
	SizeBytes   int64
	StorageKey  string
	CreatedAt   time.Time
}

// ListItem is one row of the student list: the student plus their
// enrollment in the requested year.
type ListItem struct {
	Student
	Enrollment Enrollment
}

// Profile is everything shown on a student's page.
type Profile struct {
	Student
	Guardians   []LinkedGuardian
	Enrollments []Enrollment // newest first
	Documents   []Document
}

// ---- inputs

// StudentInput is the editable personal data of a student.
type StudentInput struct {
	FullName            string
	FullNameBn          string
	DateOfBirth         *time.Time
	Gender              string
	BloodGroup          string
	Religion            string
	BirthRegistrationNo string
	Phone               string
	Email               *string
	PresentAddress      string
	PermanentAddress    string
	AdmissionDate       *time.Time // defaults to today
	Status              string     // only used on update; defaults to active
}

// GuardianInput is the editable data of a guardian.
type GuardianInput struct {
	FullName   string
	FullNameBn string
	Phone      string
	Email      *string
	Occupation string
	NID        string
	Address    string
}

// GuardianLink attaches a guardian to a student: either an existing guardian
// (GuardianID) or a new one (New). Exactly one must be set.
type GuardianLink struct {
	GuardianID *uuid.UUID
	New        *GuardianInput
	Relation   string
	IsPrimary  bool
}

// Placement is where an enrollment goes.
type Placement struct {
	AcademicYearID *uuid.UUID // nil = the active year
	ClassID        uuid.UUID
	SectionID      uuid.UUID
	Roll           int
}

// AdmissionInput admits a new student: student + guardians + enrollment,
// all in one transaction.
type AdmissionInput struct {
	StudentCode string // optional; generated as <year><0001> when empty
	Student     StudentInput
	Guardians   []GuardianLink
	Placement   Placement
}

// ListFilter filters the student list.
type ListFilter struct {
	AcademicYearID *uuid.UUID // nil = the active year
	ClassID        *uuid.UUID
	SectionID      *uuid.UUID
	Status         string
	Search         string
}

// Roll assignment modes for promotion.
const (
	RollKeep       = "keep"       // same roll as last year
	RollSequential = "sequential" // 1, 2, 3... in the given order, skipping taken rolls
	RollManual     = "manual"     // caller gives each roll
)

// PromotionItem is one enrollment to promote.
type PromotionItem struct {
	EnrollmentID uuid.UUID
	Roll         *int // required when RollMode is manual
}

// PromotionInput moves enrollments of one class into a new academic year.
type PromotionInput struct {
	ToAcademicYearID uuid.UUID
	ToClassID        *uuid.UUID // nil = the next class by numeric level
	ToSectionID      uuid.UUID
	RollMode         string
	Items            []PromotionItem
}
