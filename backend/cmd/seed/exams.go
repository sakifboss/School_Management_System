package main

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedExams creates a "Half Yearly" exam for Classes 6 and 9 with marks for
// every seeded student. Class 6 is published (results, merit list and
// marksheets are ready to view); Class 9 stays a draft so marks entry and
// publishing can be tried by hand.
func seedExams(ctx context.Context, ac academics.Service, st students.Service, ex exams.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	existing, err := ex.ListExams(ctx, nil, nil)
	if err != nil {
		return err
	}
	if len(existing) > 0 {
		log.Info("exams exist, skipped", "count", len(existing))
		return nil
	}
	year, err := ac.GetActiveAcademicYear(ctx)
	if err != nil {
		return err
	}
	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}

	for _, c := range classes {
		if c.NumericLevel != 6 && c.NumericLevel != 9 {
			continue
		}
		exam, err := ex.CreateExam(ctx, exams.ExamInput{ClassID: c.ID, Name: "Half Yearly"})
		if err != nil {
			return fmt.Errorf("create exam for %s: %w", c.Name, err)
		}
		for _, sec := range c.Sections {
			roster, err := st.ListRoster(ctx, sec.ID, year.ID)
			if err != nil {
				return err
			}
			if len(roster) == 0 {
				continue
			}
			for si, es := range exam.Subjects {
				var rows []exams.MarkInput
				for _, stu := range roster {
					if es.IsOptional && stu.Roll != 1 {
						continue // only roll 1 takes the optional subject
					}
					m := demoMarks(es, stu.Roll, si)
					m.EnrollmentID = stu.EnrollmentID
					rows = append(rows, m)
				}
				if len(rows) == 0 {
					continue
				}
				if _, err := ex.SaveMarks(ctx, exam.ID, es.ID, sec.ID, rows); err != nil {
					return fmt.Errorf("marks %s %s: %w", c.Name, es.Code, err)
				}
			}
		}
		if c.NumericLevel == 6 {
			sum, err := ex.Publish(ctx, exam.ID, false)
			if err != nil {
				return fmt.Errorf("publish %s: %w", c.Name, err)
			}
			log.Info("exam published", "class", c.Name, "exam", exam.Name, "students", sum.Students, "passed", sum.Passed)
		} else {
			log.Info("exam created (draft)", "class", c.Name, "exam", exam.Name)
		}
	}
	return nil
}

// demoMarks gives each student a different but stable profile: roll 1 is a
// topper, roll 2 is good, roll 3 fails the MCQ of one subject.
func demoMarks(es exams.ExamSubject, roll, subjectIndex int) exams.MarkInput {
	pct := map[int]int{1: 88, 2: 72, 3: 58}[roll]
	if pct == 0 {
		pct = 65
	}
	pct += (subjectIndex%3)*3 - 3 // a little variation per subject
	part := func(sc exams.Scheme) *int {
		if sc.Full == 0 {
			return nil
		}
		v := min(sc.Full*pct/100, sc.Full)
		return &v
	}
	m := exams.MarkInput{CQ: part(es.CQ), MCQ: part(es.MCQ), Practical: part(es.Practical)}
	if roll == 3 && subjectIndex == 4 && es.MCQ.Full > 0 {
		low := es.MCQ.Pass - 2 // below the MCQ pass mark -> F in this subject
		m.MCQ = &low
	}
	return m
}
