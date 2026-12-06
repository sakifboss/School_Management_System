package main

import (
	"context"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedEvents fills the calendar: this year's national holidays plus a few
// school events in the coming weeks (so the dashboard's "Upcoming events"
// has something to show whenever the seed runs).
func seedEvents(ctx context.Context, ev events.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	// A "system" manager, like the notices seed (uuid.Nil = no created_by).
	ctx = auth.WithPrincipal(ctx, &auth.Principal{SchoolID: &schoolID, Permissions: []string{events.PermRead, events.PermWrite}})

	loc, err := time.LoadLocation("Asia/Dhaka")
	if err != nil {
		loc = time.FixedZone("BDT", 6*3600)
	}
	y, m, d := time.Now().In(loc).Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	jan1, dec31 := time.Date(y, 1, 1, 0, 0, 0, 0, time.UTC), time.Date(y, 12, 31, 0, 0, 0, 0, time.UTC)
	existing, err := ev.ListEvents(ctx, events.ListFilter{From: jan1, To: dec31})
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		log.Info("events exist, skipped", "events", len(existing))
		return nil
	}

	date := func(month time.Month, day int) time.Time { return time.Date(y, month, day, 0, 0, 0, 0, time.UTC) }
	in := func(days int) time.Time { return today.AddDate(0, 0, days) }
	at := func(h, m int) *int { v := h*60 + m; return &v }

	items := []events.Input{
		{Title: "আন্তর্জাতিক মাতৃভাষা দিবস · International Mother Language Day", Category: "holiday", StartDate: date(time.February, 21)},
		{Title: "স্বাধীনতা দিবস · Independence Day", Category: "holiday", StartDate: date(time.March, 26)},
		{Title: "পহেলা বৈশাখ · Bengali New Year", Category: "holiday", StartDate: date(time.April, 14)},
		{Title: "মে দিবস · May Day", Category: "holiday", StartDate: date(time.May, 1)},
		{Title: "বিজয় দিবস · Victory Day", Category: "holiday", StartDate: date(time.December, 16)},
		{Title: "Staff meeting", Category: "meeting", StartDate: in(1), StartMinute: at(14, 30), EndMinute: at(15, 30),
			Location: "Teachers' room", AudienceRoles: []string{"school_admin", "teacher"},
			Description: "Monthly staff meeting: attendance, syllabus progress and the coming exams."},
		{Title: "অভিভাবক সমাবেশ · Parents meeting", Category: "meeting", StartDate: in(4), StartMinute: at(10, 0), EndMinute: at(12, 0),
			Location: "School auditorium", AudienceRoles: []string{"school_admin", "teacher", "guardian"},
			Description: "Class teachers meet guardians to discuss progress and attendance."},
		{Title: "Science fair", Category: "academic", StartDate: in(9), EndDate: in(10), Location: "Science building",
			Description: "Students of Class 6 to 10 show their projects. Guardians are welcome."},
		{Title: "বার্ষিক ক্রীড়া প্রতিযোগিতা · Annual Sports Day", Category: "sports", StartDate: in(14), StartMinute: at(9, 0), EndMinute: at(16, 0),
			Location: "School field", Description: "All students attend in sports uniform."},
		{Title: "Fee collection week", Category: "other", StartDate: in(20), EndDate: in(26), AudienceRoles: []string{"school_admin", "accountant", "guardian"},
			Description: "The accounts office stays open until 4 pm."},
	}
	for _, it := range items {
		if _, err := ev.CreateEvent(ctx, it); err != nil {
			return err
		}
	}
	log.Info("events seeded", "events", len(items))
	return nil
}
