package timetable

import (
	"slices"
	"time"
)

// NextClass is the next class in a routine: later today, or on the next day
// with classes (Date says which day).
type NextClass struct {
	Date  time.Time
	Entry Entry
}

var weekdayCodes = map[time.Weekday]string{
	time.Saturday: "sat", time.Sunday: "sun", time.Monday: "mon", time.Tuesday: "tue",
	time.Wednesday: "wed", time.Thursday: "thu", time.Friday: "fri",
}

// DayCode is the routine's day code ("sat".."fri") for a date.
func DayCode(t time.Time) string { return weekdayCodes[t.Weekday()] }

// TodayAndNext picks today's classes (by start time) and the next class
// from a week's entries. now must be in Dhaka time; today is its date at
// midnight. Used by the teacher dashboard and the student panel.
func TodayAndNext(entries []Entry, today, now time.Time) ([]Entry, *NextClass) {
	byDay := map[string][]Entry{}
	for _, e := range entries {
		byDay[e.Day] = append(byDay[e.Day], e)
	}
	for _, list := range byDay {
		slices.SortFunc(list, func(a, b Entry) int { return a.StartMinute - b.StartMinute })
	}
	todays := byDay[DayCode(today)]
	if todays == nil {
		todays = []Entry{}
	}
	minute := now.Hour()*60 + now.Minute()
	for _, e := range todays {
		if e.StartMinute > minute {
			return todays, &NextClass{Date: today, Entry: e}
		}
	}
	for d := 1; d <= 7; d++ {
		day := today.AddDate(0, 0, d)
		if list := byDay[DayCode(day)]; len(list) > 0 {
			return todays, &NextClass{Date: day, Entry: list[0]}
		}
	}
	return todays, nil
}
