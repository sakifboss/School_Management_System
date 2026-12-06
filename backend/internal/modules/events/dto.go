package events

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// eventRequest creates or replaces an event. Dates are "YYYY-MM-DD"; times
// are "HH:MM" in Dhaka time, both empty for an all-day event. end_date may
// be left out for a one-day event.
type eventRequest struct {
	Title         string      `json:"title" validate:"required,max=200"`
	Description   string      `json:"description" validate:"max=5000"`
	Category      string      `json:"category"`
	StartDate     httpx.Date  `json:"start_date"`
	EndDate       *httpx.Date `json:"end_date"`
	StartTime     string      `json:"start_time"`
	EndTime       string      `json:"end_time"`
	Location      string      `json:"location" validate:"max=200"`
	AudienceRoles []string    `json:"audience_roles" validate:"max=6"`
}

func (r eventRequest) input() (Input, error) {
	in := Input{
		Title: r.Title, Description: r.Description, Category: r.Category, StartDate: r.StartDate.Time,
		Location: r.Location, AudienceRoles: r.AudienceRoles,
	}
	if r.EndDate != nil {
		in.EndDate = r.EndDate.Time
	}
	d := map[string]any{}
	if t := strings.TrimSpace(r.StartTime); t != "" {
		m := parseClock(t)
		if m < 0 {
			d["start_time"] = "must be a time like 10:00"
		}
		in.StartMinute = &m
	}
	if t := strings.TrimSpace(r.EndTime); t != "" {
		m := parseClock(t)
		if m < 0 {
			d["end_time"] = "must be a time like 12:00"
		}
		in.EndMinute = &m
	}
	if len(d) > 0 {
		return Input{}, errInvalid(d)
	}
	return in, nil
}

// parseClock reads "08:05" as minutes after midnight; -1 if it isn't a time.
func parseClock(s string) int {
	h, m, ok := strings.Cut(s, ":")
	hh, err1 := strconv.Atoi(h)
	mm, err2 := strconv.Atoi(m)
	if !ok || err1 != nil || err2 != nil || len(m) != 2 || hh < 0 || hh > 24 || mm < 0 || mm > 59 || (hh == 24 && mm != 0) {
		return -1
	}
	return hh*60 + mm
}

func formatClock(m *int) *string {
	if m == nil {
		return nil
	}
	s := fmt.Sprintf("%02d:%02d", *m/60, *m%60)
	return &s
}

// EventResponse is the JSON form of an event (exported for the dashboard).
type EventResponse struct {
	ID            uuid.UUID  `json:"id"`
	Title         string     `json:"title"`
	Description   string     `json:"description"`
	Category      string     `json:"category"`
	StartDate     httpx.Date `json:"start_date"`
	EndDate       httpx.Date `json:"end_date"`
	AllDay        bool       `json:"all_day"`
	StartTime     *string    `json:"start_time"` // "HH:MM", null when all day
	EndTime       *string    `json:"end_time"`
	Location      string     `json:"location"`
	AudienceRoles []string   `json:"audience_roles"`
	CreatedBy     *uuid.UUID `json:"created_by"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

// ToResponse maps an event to its JSON form.
func ToResponse(e Event) EventResponse {
	return EventResponse{
		ID: e.ID, Title: e.Title, Description: e.Description, Category: e.Category,
		StartDate: httpx.NewDate(e.StartDate), EndDate: httpx.NewDate(e.EndDate), AllDay: e.AllDay(),
		StartTime: formatClock(e.StartMinute), EndTime: formatClock(e.EndMinute), Location: e.Location,
		AudienceRoles: e.AudienceRoles, CreatedBy: e.CreatedBy, CreatedAt: e.CreatedAt, UpdatedAt: e.UpdatedAt,
	}
}

// ToResponses maps a list of events.
func ToResponses(list []Event) []EventResponse {
	out := make([]EventResponse, len(list))
	for i, e := range list {
		out[i] = ToResponse(e)
	}
	return out
}
