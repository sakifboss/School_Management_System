// Package attendance owns daily student attendance: marking a whole section
// in one request, edit rules (same day vs past days), and reports.
// Records reference enrollments, never students directly.
package attendance

import (
	"time"

	"github.com/google/uuid"
)

// Attendance statuses.
const (
	StatusPresent = "present"
	StatusAbsent  = "absent"
	StatusLate    = "late"
	StatusLeave   = "leave"
)

// Permissions (seeded by migration 000008).
const (
	PermRead     = "attendance:read"
	PermWrite    = "attendance:write"
	PermEditPast = "attendance:edit_past"
)

// Entry is one student's line in a day's register. Status is nil when the
// student has not been marked yet.
type Entry struct {
	EnrollmentID uuid.UUID
	StudentID    uuid.UUID
	StudentCode  string
	FullName     string
	FullNameBn   string
	Roll         int
	Status       *string
	Remarks      string
}

// Register is a section's attendance for one day.
type Register struct {
	Date           time.Time
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	ClassName      string
	SectionID      uuid.UUID
	SectionName    string
	Entries        []Entry
	Counts         Counts
	Unmarked       int
	// Editable tells the UI whether the caller may save this register
	// (today needs attendance:write, past days need attendance:edit_past).
	Editable bool
}

// RecordInput is one student's status in a save request.
type RecordInput struct {
	EnrollmentID uuid.UUID
	Status       string
	Remarks      string
}

// DailyRow summarizes one section on one day.
type DailyRow struct {
	ClassID     uuid.UUID
	ClassName   string
	SectionID   uuid.UUID
	SectionName string
	Enrolled    int
	Counts      Counts
	Unmarked    int
}

// MonthlyRow is one student's totals for a month.
type MonthlyRow struct {
	EnrollmentID uuid.UUID
	StudentCode  string
	FullName     string
	FullNameBn   string
	Roll         int
	Counts       Counts
}

// MonthlyReport is a section's monthly attendance.
type MonthlyReport struct {
	Month       time.Time // first day of the month
	ClassName   string
	SectionID   uuid.UUID
	SectionName string
	Rows        []MonthlyRow
}

// Day is one dated record.
type Day struct {
	Date    time.Time
	Status  string
	Remarks string
}

// StudentAttendance is one enrollment's records in a date range.
type StudentAttendance struct {
	EnrollmentID uuid.UUID
	From, To     time.Time
	Days         []Day
	Counts       Counts
}
