package httpx

import (
	"encoding/json"
	"fmt"
	"time"
)

// Date is a calendar date sent as "YYYY-MM-DD" in JSON (no time, no zone).
// Use it in request/response DTOs for things like academic year start dates.
type Date struct{ time.Time }

// NewDate wraps t, dropping the time of day.
func NewDate(t time.Time) Date {
	y, m, d := t.Date()
	return Date{time.Date(y, m, d, 0, 0, 0, 0, time.UTC)}
}

func (d Date) MarshalJSON() ([]byte, error) {
	if d.IsZero() {
		return []byte("null"), nil
	}
	return json.Marshal(d.Format(time.DateOnly))
}

func (d *Date) UnmarshalJSON(b []byte) error {
	if string(b) == "null" {
		*d = Date{}
		return nil
	}
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return fmt.Errorf("date must be a string like 2026-01-31")
	}
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		return fmt.Errorf("date must look like 2026-01-31")
	}
	d.Time = t
	return nil
}
