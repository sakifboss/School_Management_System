// Package events is the school calendar: holidays, exams, meetings and
// other dated events, each shown to everyone or to some roles only.
package events

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Permission strings used by this module.
const (
	PermRead  = "events:read"
	PermWrite = "events:write"
)

// Categories an event can have (the calendar colours them).
var Categories = []string{"holiday", "exam", "meeting", "sports", "cultural", "academic", "other"}

// AudienceRoles are the roles an event can be limited to (same list as
// notices).
var AudienceRoles = []string{"school_admin", "teacher", "accountant", "librarian", "student", "guardian"}

// Limits.
const (
	MaxRangeDays = 366 // GET /events?from&to: at most a year at once
	MaxListed    = 500 // events returned for one range
	MaxTitle     = 200
	MaxBody      = 5000
	MaxLocation  = 200
)

// Event is one calendar entry. StartMinute/EndMinute nil = all day.
type Event struct {
	ID            uuid.UUID
	Title         string
	Description   string
	Category      string
	StartDate     time.Time
	EndDate       time.Time
	StartMinute   *int
	EndMinute     *int
	Location      string
	AudienceRoles []string
	CreatedBy     *uuid.UUID
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

// AllDay reports whether the event has no time of day.
func (e Event) AllDay() bool { return e.StartMinute == nil }

// Input creates or replaces an event. Both minutes nil = all day.
type Input struct {
	Title         string
	Description   string
	Category      string
	StartDate     time.Time
	EndDate       time.Time
	StartMinute   *int
	EndMinute     *int
	Location      string
	AudienceRoles []string
}

// ListFilter selects the events overlapping From..To (inclusive days).
type ListFilter struct {
	From     time.Time
	To       time.Time
	Category string
}

// normalize trims the input and returns field errors (empty = valid).
// It is a pure function so the rules are easy to unit test.
func normalize(in *Input) map[string]any {
	d := map[string]any{}
	in.Title = strings.TrimSpace(in.Title)
	in.Description = strings.TrimSpace(in.Description)
	in.Location = strings.TrimSpace(in.Location)
	if in.Category == "" {
		in.Category = "other"
	}
	if in.Title == "" || len([]rune(in.Title)) > MaxTitle {
		d["title"] = fmt.Sprintf("is required (at most %d characters)", MaxTitle)
	}
	if len([]rune(in.Description)) > MaxBody {
		d["description"] = fmt.Sprintf("must be at most %d characters", MaxBody)
	}
	if len([]rune(in.Location)) > MaxLocation {
		d["location"] = fmt.Sprintf("must be at most %d characters", MaxLocation)
	}
	if !slices.Contains(Categories, in.Category) {
		d["category"] = "must be one of: " + strings.Join(Categories, " ")
	}
	switch {
	case in.StartDate.IsZero():
		d["start_date"] = "is required"
	case in.EndDate.IsZero():
		in.EndDate = in.StartDate // a one-day event
	case in.EndDate.Before(in.StartDate):
		d["end_date"] = "must be on or after start_date"
	case in.EndDate.Sub(in.StartDate) > MaxRangeDays*24*time.Hour:
		d["end_date"] = fmt.Sprintf("an event can last at most %d days", MaxRangeDays)
	}
	switch {
	case (in.StartMinute == nil) != (in.EndMinute == nil):
		d["end_time"] = "give both start_time and end_time, or neither for an all-day event"
	case in.StartMinute != nil:
		if *in.StartMinute < 0 || *in.StartMinute > 1439 {
			d["start_time"] = "must be a time like 10:00"
		}
		if *in.EndMinute < 1 || *in.EndMinute > 1440 {
			d["end_time"] = "must be a time like 12:00"
		} else if _, bad := d["end_date"]; !bad && in.EndDate.Equal(in.StartDate) && *in.EndMinute <= *in.StartMinute {
			d["end_time"] = "must be after start_time"
		}
	}
	roles := []string{} // never nil: the column is NOT NULL
	for _, r := range in.AudienceRoles {
		if !slices.Contains(AudienceRoles, r) {
			d["audience_roles"] = "each must be one of: " + strings.Join(AudienceRoles, " ")
			break
		}
		if !slices.Contains(roles, r) {
			roles = append(roles, r)
		}
	}
	slices.Sort(roles)
	in.AudienceRoles = roles
	return d
}
