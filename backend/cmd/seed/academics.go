package main

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

func part(full, pass int) academics.MarkPart {
	return academics.MarkPart{FullMarks: full, PassMarks: pass}
}

// Subjects modeled on the SSC (Class 9-10) and junior structure.
var demoSubjects = []academics.SubjectInput{
	{Code: "101", Name: "Bangla 1st Paper", NameBn: "বাংলা ১ম পত্র", CQ: part(70, 23), MCQ: part(30, 10)},
	{Code: "102", Name: "Bangla 2nd Paper", NameBn: "বাংলা ২য় পত্র", CQ: part(70, 23), MCQ: part(30, 10)},
	{Code: "107", Name: "English 1st Paper", NameBn: "ইংরেজি ১ম পত্র", CQ: part(100, 33)},
	{Code: "108", Name: "English 2nd Paper", NameBn: "ইংরেজি ২য় পত্র", CQ: part(100, 33)},
	{Code: "109", Name: "Mathematics", NameBn: "গণিত", CQ: part(70, 23), MCQ: part(30, 10)},
	{Code: "127", Name: "Science", NameBn: "বিজ্ঞান", CQ: part(70, 23), MCQ: part(30, 10)},
	{Code: "150", Name: "Bangladesh and Global Studies", NameBn: "বাংলাদেশ ও বিশ্বপরিচয়", CQ: part(70, 23), MCQ: part(30, 10)},
	{Code: "154", Name: "Information and Communication Technology", NameBn: "তথ্য ও যোগাযোগ প্রযুক্তি", CQ: part(25, 8), MCQ: part(25, 8), Practical: part(25, 8)},
	{Code: "126", Name: "Higher Mathematics", NameBn: "উচ্চতর গণিত", CQ: part(50, 17), MCQ: part(25, 8), Practical: part(25, 8)},
}

// seedAcademics creates the 2026 year, classes 6-10 with sections and their
// subjects. Safe to re-run: existing rows are reused.
func seedAcademics(ctx context.Context, svc academics.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	all := httpx.Page{Page: 1, PageSize: httpx.MaxPageSize}

	// Academic year
	years, _, err := svc.ListAcademicYears(ctx, all)
	if err != nil {
		return err
	}
	if len(years) == 0 {
		y, err := svc.CreateAcademicYear(ctx, academics.AcademicYearInput{
			Name:      "2026",
			StartDate: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC),
			EndDate:   time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC),
		})
		if err != nil {
			return fmt.Errorf("create year: %w", err)
		}
		if _, err := svc.ActivateAcademicYear(ctx, y.ID); err != nil {
			return fmt.Errorf("activate year: %w", err)
		}
		log.Info("academic year created", "name", y.Name, "active", true)
	}

	// Subjects (by code)
	existingSubj, _, err := svc.ListSubjects(ctx, "", all)
	if err != nil {
		return err
	}
	subjByCode := map[string]uuid.UUID{}
	for _, s := range existingSubj {
		subjByCode[s.Code] = s.ID
	}
	for _, in := range demoSubjects {
		if _, ok := subjByCode[in.Code]; ok {
			continue
		}
		s, err := svc.CreateSubject(ctx, in)
		if err != nil {
			return fmt.Errorf("create subject %s: %w", in.Code, err)
		}
		subjByCode[s.Code] = s.ID
	}

	// Classes 6-10 with sections (by level)
	existing, _, err := svc.ListClasses(ctx, all)
	if err != nil {
		return err
	}
	classByLevel := map[int]academics.Class{}
	for _, c := range existing {
		classByLevel[c.NumericLevel] = c
	}
	for level := 6; level <= 10; level++ {
		c, ok := classByLevel[level]
		if !ok {
			c, err = svc.CreateClass(ctx, academics.ClassInput{Name: fmt.Sprintf("Class %d", level), NumericLevel: level})
			if err != nil {
				return fmt.Errorf("create class %d: %w", level, err)
			}
			capacity := 45
			for _, name := range []string{"A", "B"} {
				if _, err := svc.CreateSection(ctx, c.ID, academics.SectionInput{Name: name, Capacity: &capacity}); err != nil {
					return fmt.Errorf("create section: %w", err)
				}
			}

			// Higher Math is the optional 4th subject in Classes 9-10 and is
			// not taught below that; ICT is taught from Class 6.
			codes := []string{"101", "102", "107", "108", "109", "127", "150", "154"}
			var list []academics.ClassSubjectInput
			for _, code := range codes {
				list = append(list, academics.ClassSubjectInput{SubjectID: subjByCode[code]})
			}
			if level >= 9 {
				list = append(list, academics.ClassSubjectInput{SubjectID: subjByCode["126"], IsOptional: true})
			}
			if _, err := svc.SetClassSubjects(ctx, c.ID, list); err != nil {
				return fmt.Errorf("set class subjects: %w", err)
			}
			log.Info("class created", "name", c.Name, "sections", 2, "subjects", len(list))
		}
	}
	return nil
}
