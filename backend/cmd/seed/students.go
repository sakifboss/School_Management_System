package main

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

type demoStudent struct {
	name, nameBn, gender string
	level                int
	section              string
	roll                 int
	guardian, phone, rel string
}

// Rafiq and Sumaiya are siblings: the second one reuses the guardian.
var demoStudents = []demoStudent{
	{"Rafiq Islam", "রফিক ইসলাম", "male", 6, "A", 1, "Jamal Islam", "01711000101", "father"},
	{"Ayesha Siddika", "আয়েশা সিদ্দিকা", "female", 6, "A", 2, "Rahima Khatun", "01711000102", "mother"},
	{"Tanvir Ahmed", "তানভীর আহমেদ", "male", 6, "A", 3, "Kamal Ahmed", "01711000103", "father"},
	{"Mim Akter", "মিম আক্তার", "female", 6, "B", 1, "Selina Akter", "01711000104", "mother"},
	{"Sakib Hasan", "সাকিব হাসান", "male", 6, "B", 2, "Habib Hasan", "01711000105", "father"},
	{"Sumaiya Islam", "সুমাইয়া ইসলাম", "female", 9, "A", 1, "Jamal Islam", "01711000101", "father"},
	{"Arif Hossain", "আরিফ হোসেন", "male", 9, "A", 2, "Monir Hossain", "01711000107", "father"},
}

func seedStudents(ctx context.Context, ac academics.Service, st students.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	if _, total, err := st.ListStudents(ctx, students.ListFilter{}, httpx.Page{Page: 1, PageSize: 1}); err != nil {
		return err
	} else if total > 0 {
		log.Info("students exist, skipped", "count", total)
		return nil
	}

	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	find := func(level int, section string) (uuid.UUID, uuid.UUID, bool) {
		for _, c := range classes {
			if c.NumericLevel == level {
				for _, s := range c.Sections {
					if s.Name == section {
						return c.ID, s.ID, true
					}
				}
			}
		}
		return uuid.Nil, uuid.Nil, false
	}

	guardianByPhone := map[string]uuid.UUID{}
	for _, d := range demoStudents {
		classID, sectionID, ok := find(d.level, d.section)
		if !ok {
			return fmt.Errorf("class %d section %s not found", d.level, d.section)
		}
		link := students.GuardianLink{New: &students.GuardianInput{FullName: d.guardian, Phone: d.phone}, Relation: d.rel}
		if id, ok := guardianByPhone[d.phone]; ok {
			link = students.GuardianLink{GuardianID: &id, Relation: d.rel}
		}
		p, err := st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: d.name, FullNameBn: d.nameBn, Gender: d.gender},
			Guardians: []students.GuardianLink{link},
			Placement: students.Placement{ClassID: classID, SectionID: sectionID, Roll: d.roll},
		})
		if err != nil {
			return fmt.Errorf("admit %s: %w", d.name, err)
		}
		guardianByPhone[d.phone] = p.Guardians[0].ID
		log.Info("student admitted", "code", p.StudentCode, "name", d.name, "class", d.level, "section", d.section, "roll", d.roll)
	}
	return nil
}
