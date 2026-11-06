package main

import (
	"context"
	"log/slog"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedTimetable sets the bell schedule (six periods and a tiffin break),
// four rooms, and a routine built from the teaching assignments: every
// assigned subject gets three classes a week in its section's home room.
// The service's clash checks pick free slots, so the demo has no clashes.
func seedTimetable(ctx context.Context, sf staff.Service, tt timetable.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	existing, err := tt.ListPeriods(ctx)
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		log.Info("timetable exists, skipped", "periods", len(existing))
		return nil
	}

	type bell struct {
		name     string
		from, to int
		brk      bool
	}
	at := func(h, m int) int { return h*60 + m }
	var periods []timetable.Period
	for _, b := range []bell{
		{"1st period", at(8, 0), at(8, 45), false},
		{"2nd period", at(8, 45), at(9, 30), false},
		{"3rd period", at(9, 30), at(10, 15), false},
		{"Tiffin", at(10, 15), at(10, 45), true},
		{"4th period", at(10, 45), at(11, 30), false},
		{"5th period", at(11, 30), at(12, 15), false},
		{"6th period", at(12, 15), at(13, 0), false},
	} {
		p, err := tt.CreatePeriod(ctx, timetable.PeriodInput{Name: b.name, StartMinute: b.from, EndMinute: b.to, IsBreak: b.brk})
		if err != nil {
			return err
		}
		if !p.IsBreak {
			periods = append(periods, p)
		}
	}

	rooms := map[string]timetable.Room{}
	for _, name := range []string{"Room 101", "Room 102", "Room 201", "Science Lab"} {
		r, err := tt.CreateRoom(ctx, timetable.RoomInput{Name: name})
		if err != nil {
			return err
		}
		rooms[name] = r
	}
	// Home rooms of the sections that have students.
	home := map[string]string{"Class 6 · A": "Room 101", "Class 6 · B": "Room 102", "Class 9 · A": "Room 201"}

	assignments, err := sf.ListAssignments(ctx, staff.AssignmentFilter{})
	if err != nil {
		return err
	}
	placed := 0
	for i, a := range assignments {
		room, ok := rooms[home[a.ClassName+" · "+a.SectionName]]
		if !ok {
			continue // a section without students in the demo
		}
		days := []string{"sat", "mon", "wed"}
		if i%2 == 1 {
			days = []string{"sun", "tue", "thu"}
		}
		for _, d := range days {
			// The first period where the section, teacher and room are all free.
			for _, p := range periods {
				_, err := tt.CreateEntry(ctx, timetable.EntryInput{
					Day: d, PeriodID: p.ID, SectionID: a.SectionID, SubjectID: a.SubjectID, StaffID: a.StaffID, RoomID: &room.ID,
				})
				if err == nil {
					placed++
					break
				}
				if httpx.AsAppError(err).Code != "timetable_clash" {
					return err
				}
			}
		}
	}
	log.Info("timetable seeded", "periods", len(periods), "rooms", len(rooms), "classes", placed)
	return nil
}
