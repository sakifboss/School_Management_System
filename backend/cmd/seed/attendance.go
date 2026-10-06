package main

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedAttendance marks the last 10 school days (Bangladesh weekend is Friday
// and Saturday) for every section that has students. Today is left unmarked
// so the register can be tried by hand. Statuses are deterministic, so
// re-running the seed rewrites the same data (UpsertAttendance).
func seedAttendance(ctx context.Context, ac academics.Service, st students.Service, att attendance.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	year, err := ac.GetActiveAcademicYear(ctx)
	if err != nil {
		return err
	}
	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}

	var days []time.Time
	for d := att.Today().AddDate(0, 0, -1); len(days) < 10; d = d.AddDate(0, 0, -1) {
		if d.Before(year.StartDate) {
			break
		}
		if wd := d.Weekday(); wd == time.Friday || wd == time.Saturday {
			continue
		}
		days = append(days, d)
	}

	marked := 0
	for _, c := range classes {
		for _, sec := range c.Sections {
			roster, err := st.ListRoster(ctx, sec.ID, year.ID)
			if err != nil {
				return err
			}
			if len(roster) == 0 {
				continue
			}
			for di, d := range days {
				recs := make([]attendance.RecordInput, len(roster))
				for i, r := range roster {
					recs[i] = attendance.RecordInput{EnrollmentID: r.EnrollmentID, Status: demoStatus(r.Roll, di)}
				}
				if _, err := att.Mark(ctx, sec.ID, d, recs); err != nil {
					return fmt.Errorf("mark %s-%s %s: %w", c.Name, sec.Name, d.Format(time.DateOnly), err)
				}
				marked++
			}
		}
	}
	log.Info("attendance seeded", "school_days", len(days), "section_days", marked)
	return nil
}

// demoStatus spreads absences, lates and a leave across students and days.
func demoStatus(roll, day int) string {
	switch {
	case roll == 3 && day < 2:
		return attendance.StatusLeave // a two-day sick leave
	case (roll+day)%7 == 0:
		return attendance.StatusAbsent
	case (roll*3+day)%11 == 0:
		return attendance.StatusLate
	default:
		return attendance.StatusPresent
	}
}
