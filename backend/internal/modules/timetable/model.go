package timetable

import (
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Permission strings used by this module.
const (
	PermRead  = "timetable:read"
	PermWrite = "timetable:write"
)

// Days are the week's days in Bangladeshi school order (Saturday first).
// Schools usually work Saturday to Thursday; Friday is allowed for the few
// that hold classes then.
var Days = []string{"sat", "sun", "mon", "tue", "wed", "thu", "fri"}

// DayNames are the English names used in clash messages.
var DayNames = map[string]string{
	"sat": "Saturday", "sun": "Sunday", "mon": "Monday", "tue": "Tuesday",
	"wed": "Wednesday", "thu": "Thursday", "fri": "Friday",
}

// Period is one slot of the bell schedule, e.g. "1st period" 08:00-08:45.
type Period struct {
	ID          uuid.UUID
	Name        string
	StartMinute int // minutes after midnight, Dhaka time
	EndMinute   int
	IsBreak     bool // tiffin: no classes can be put in it
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

// Room is a class room or lab.
type Room struct {
	ID        uuid.UUID
	Name      string
	Capacity  *int
	CreatedAt time.Time
	UpdatedAt time.Time
}

// Entry is one class in the routine, with the names a UI needs.
type Entry struct {
	ID             uuid.UUID
	AcademicYearID uuid.UUID
	Day            string
	PeriodID       uuid.UUID
	PeriodName     string
	StartMinute    int
	EndMinute      int
	ClassID        uuid.UUID
	ClassName      string
	SectionID      uuid.UUID
	SectionName    string
	SubjectID      uuid.UUID
	SubjectCode    string
	SubjectName    string
	StaffID        uuid.UUID
	StaffName      string
	RoomID         *uuid.UUID
	RoomName       string
}

// Slot is "Sunday, 2nd period" for messages.
func (e Entry) Slot() string { return DayNames[e.Day] + ", " + e.PeriodName }

// PeriodInput creates or replaces a period. Times are "HH:MM" in the handler
// and minutes here.
type PeriodInput struct {
	Name        string
	StartMinute int
	EndMinute   int
	IsBreak     bool
}

// RoomInput creates or replaces a room.
type RoomInput struct {
	Name     string
	Capacity *int
}

// EntryInput puts (or moves) a class in the routine. AcademicYearID nil =
// the active year (create only; a class keeps its year when moved).
type EntryInput struct {
	AcademicYearID *uuid.UUID
	Day            string
	PeriodID       uuid.UUID
	SectionID      uuid.UUID
	SubjectID      uuid.UUID
	StaffID        uuid.UUID
	RoomID         *uuid.UUID
}

// ViewFilter picks one routine: exactly one of SectionID, StaffID, RoomID.
type ViewFilter struct {
	AcademicYearID *uuid.UUID
	SectionID      *uuid.UUID
	StaffID        *uuid.UUID
	RoomID         *uuid.UUID
}

// View is one routine: whose it is, the periods (columns) and the classes.
type View struct {
	AcademicYearID uuid.UUID
	Kind           string // section | teacher | room
	ID             uuid.UUID
	Name           string // "Class 6 · A", "Karim Hossain", "Room 101"
	Days           []string
	Periods        []Period
	Entries        []Entry
}

// Conflict is an entry already in the slot that clashes with a new one.
type Conflict struct {
	Kind  string // section | teacher | room
	Entry Entry
}

// Message explains a conflict in one sentence, naming who and what.
func (c Conflict) Message() string {
	e := c.Entry
	where := e.ClassName + " · " + e.SectionName
	switch c.Kind {
	case "teacher":
		return fmt.Sprintf("%s already teaches %s (%s) on %s", e.StaffName, where, e.SubjectName, e.Slot())
	case "room":
		return fmt.Sprintf("%s is already used by %s (%s) on %s", e.RoomName, where, e.SubjectName, e.Slot())
	default:
		return fmt.Sprintf("%s already has %s with %s on %s", where, e.SubjectName, e.StaffName, e.Slot())
	}
}

// FormatClock turns minutes after midnight into "08:05".
func FormatClock(m int) string { return fmt.Sprintf("%02d:%02d", m/60, m%60) }
