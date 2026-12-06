package timetable

import (
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

// periodRequest creates or replaces a period; times are "HH:MM" (Dhaka).
type periodRequest struct {
	Name      string `json:"name" validate:"required,max=50"`
	StartTime string `json:"start_time" validate:"required"`
	EndTime   string `json:"end_time" validate:"required"`
	IsBreak   bool   `json:"is_break"`
}

// parseClock reads "08:05" as minutes after midnight; -1 if it isn't a time.
func parseClock(s string) int {
	h, m, ok := strings.Cut(strings.TrimSpace(s), ":")
	hh, err1 := strconv.Atoi(h)
	mm, err2 := strconv.Atoi(m)
	if !ok || err1 != nil || err2 != nil || len(m) != 2 || hh < 0 || hh > 24 || mm < 0 || mm > 59 || (hh == 24 && mm != 0) {
		return -1
	}
	return hh*60 + mm
}

func (r periodRequest) input() (PeriodInput, error) {
	in := PeriodInput{Name: r.Name, StartMinute: parseClock(r.StartTime), EndMinute: parseClock(r.EndTime), IsBreak: r.IsBreak}
	d := map[string]any{}
	if in.StartMinute < 0 {
		d["start_time"] = "must be a time like 08:00"
	}
	if in.EndMinute < 0 {
		d["end_time"] = "must be a time like 08:45"
	}
	if len(d) > 0 {
		return PeriodInput{}, errInvalid(d)
	}
	return in, nil
}

type roomRequest struct {
	Name     string `json:"name" validate:"required,max=50"`
	Capacity *int   `json:"capacity"`
}

// entryRequest puts or moves a class. room_id is optional.
type entryRequest struct {
	AcademicYearID *string `json:"academic_year_id" validate:"omitempty,uuid"`
	Day            string  `json:"day" validate:"required"`
	PeriodID       string  `json:"period_id" validate:"required,uuid"`
	SectionID      string  `json:"section_id" validate:"required,uuid"`
	SubjectID      string  `json:"subject_id" validate:"required,uuid"`
	StaffID        string  `json:"staff_id" validate:"required,uuid"`
	RoomID         *string `json:"room_id" validate:"omitempty,uuid"`
}

// parseOpt parses an optional UUID already checked by the validator.
func parseOpt(s *string) *uuid.UUID {
	if s == nil || *s == "" {
		return nil
	}
	id := uuid.MustParse(*s)
	return &id
}

func (r entryRequest) input() EntryInput {
	return EntryInput{
		AcademicYearID: parseOpt(r.AcademicYearID), Day: strings.ToLower(r.Day),
		PeriodID: uuid.MustParse(r.PeriodID), SectionID: uuid.MustParse(r.SectionID),
		SubjectID: uuid.MustParse(r.SubjectID), StaffID: uuid.MustParse(r.StaffID), RoomID: parseOpt(r.RoomID),
	}
}

// PeriodResponse is the JSON form of a period.
type PeriodResponse struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	StartTime string    `json:"start_time"`
	EndTime   string    `json:"end_time"`
	IsBreak   bool      `json:"is_break"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toPeriodResponse(p Period) PeriodResponse {
	return PeriodResponse{ID: p.ID, Name: p.Name, StartTime: FormatClock(p.StartMinute), EndTime: FormatClock(p.EndMinute),
		IsBreak: p.IsBreak, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt}
}

// RoomResponse is the JSON form of a room.
type RoomResponse struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Capacity  *int      `json:"capacity"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toRoomResponse(r Room) RoomResponse {
	return RoomResponse{ID: r.ID, Name: r.Name, Capacity: r.Capacity, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

// EntryResponse is the JSON form of one class in a routine.
type EntryResponse struct {
	ID             uuid.UUID  `json:"id"`
	AcademicYearID uuid.UUID  `json:"academic_year_id"`
	Day            string     `json:"day"`
	PeriodID       uuid.UUID  `json:"period_id"`
	PeriodName     string     `json:"period_name"`
	StartTime      string     `json:"start_time"`
	EndTime        string     `json:"end_time"`
	ClassID        uuid.UUID  `json:"class_id"`
	ClassName      string     `json:"class_name"`
	SectionID      uuid.UUID  `json:"section_id"`
	SectionName    string     `json:"section_name"`
	SubjectID      uuid.UUID  `json:"subject_id"`
	SubjectCode    string     `json:"subject_code"`
	SubjectName    string     `json:"subject_name"`
	StaffID        uuid.UUID  `json:"staff_id"`
	StaffName      string     `json:"staff_name"`
	RoomID         *uuid.UUID `json:"room_id"`
	RoomName       string     `json:"room_name"`
}

// ToEntryResponse maps an entry to JSON (also used inside clash errors).
func ToEntryResponse(e Entry) EntryResponse {
	return EntryResponse{
		ID: e.ID, AcademicYearID: e.AcademicYearID, Day: e.Day, PeriodID: e.PeriodID, PeriodName: e.PeriodName,
		StartTime: FormatClock(e.StartMinute), EndTime: FormatClock(e.EndMinute),
		ClassID: e.ClassID, ClassName: e.ClassName, SectionID: e.SectionID, SectionName: e.SectionName,
		SubjectID: e.SubjectID, SubjectCode: e.SubjectCode, SubjectName: e.SubjectName,
		StaffID: e.StaffID, StaffName: e.StaffName, RoomID: e.RoomID, RoomName: e.RoomName,
	}
}

type viewResponse struct {
	AcademicYearID uuid.UUID        `json:"academic_year_id"`
	Kind           string           `json:"kind"`
	ID             uuid.UUID        `json:"id"`
	Name           string           `json:"name"`
	Days           []string         `json:"days"`
	Periods        []PeriodResponse `json:"periods"`
	Entries        []EntryResponse  `json:"entries"`
}

func toViewResponse(v View) viewResponse {
	out := viewResponse{AcademicYearID: v.AcademicYearID, Kind: v.Kind, ID: v.ID, Name: v.Name, Days: v.Days,
		Periods: make([]PeriodResponse, len(v.Periods)), Entries: make([]EntryResponse, len(v.Entries))}
	for i, p := range v.Periods {
		out.Periods[i] = toPeriodResponse(p)
	}
	for i, e := range v.Entries {
		out.Entries[i] = ToEntryResponse(e)
	}
	return out
}

// ToPeriodResponse is the JSON form of a period, for other modules' views.
func ToPeriodResponse(p Period) PeriodResponse { return toPeriodResponse(p) }
