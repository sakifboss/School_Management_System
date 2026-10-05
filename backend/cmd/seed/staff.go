package main

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

type demoStaff struct {
	code, name, nameBn, typ, designation, gender, phone string
	loginEmail                                          string // existing seeded user to link, if any
}

var demoStaffList = []demoStaff{
	{"H-001", "Rahim Uddin", "রহিম উদ্দিন", staff.TypeAdmin, "Head Teacher", "male", "01700000010", "admin@dms.edu.bd"},
	{"T-001", "Karim Hossain", "করিম হোসেন", staff.TypeTeacher, "Assistant Teacher", "male", "01700000011", "teacher@dms.edu.bd"},
	{"T-002", "Shirin Sultana", "শিরিন সুলতানা", staff.TypeTeacher, "Assistant Teacher", "female", "01700000012", ""},
	{"T-003", "Abdur Rahman", "আব্দুর রহমান", staff.TypeTeacher, "Senior Teacher", "male", "01700000013", ""},
	{"A-001", "Nasrin Akter", "নাসরিন আক্তার", staff.TypeAccountant, "Accountant", "female", "01700000014", "accountant@dms.edu.bd"},
	{"S-001", "Abul Kalam", "আবুল কালাম", staff.TypeSupport, "Office Assistant", "male", "01700000015", ""},
}

// Who teaches what (class level, section, subject code, staff code).
var demoAssignments = []struct {
	level            int
	section, subject string
	staff            string
}{
	{6, "A", "109", "T-001"}, // Karim: Math 6-A
	{6, "B", "109", "T-001"}, // Karim: Math 6-B
	{9, "A", "127", "T-003"}, // Abdur: Science 9-A (Karim does NOT teach 9-A, to show the scope)
	{6, "A", "101", "T-002"}, // Shirin: Bangla 1st 6-A
	{6, "B", "101", "T-002"}, // Shirin: Bangla 1st 6-B
	{9, "A", "107", "T-003"}, // Abdur: English 1st 9-A
	{9, "A", "109", "T-003"}, // Abdur: Math 9-A
}

var demoClassTeachers = []struct {
	level          int
	section, staff string
}{
	{6, "A", "T-001"},
	{6, "B", "T-002"},
	{9, "A", "T-003"},
}

func seedStaff(ctx context.Context, ac academics.Service, accounts authmod.Service, sf staff.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	if _, total, err := sf.ListStaff(ctx, staff.StaffFilter{}, httpx.Page{Page: 1, PageSize: 1}); err != nil {
		return err
	} else if total > 0 {
		log.Info("staff exist, skipped", "count", total)
		return nil
	}

	byCode := map[string]uuid.UUID{}
	for _, d := range demoStaffList {
		in := staff.StaffInput{
			EmployeeCode: d.code, FullName: d.name, FullNameBn: d.nameBn, StaffType: d.typ,
			Designation: d.designation, Gender: d.gender, Phone: d.phone,
		}
		if d.loginEmail != "" {
			u, err := accounts.FindUserByEmail(ctx, d.loginEmail)
			if err != nil {
				return fmt.Errorf("find user %s: %w", d.loginEmail, err)
			}
			in.UserID = &u.ID
		}
		st, err := sf.CreateStaff(ctx, in)
		if err != nil {
			return fmt.Errorf("create staff %s: %w", d.code, err)
		}
		byCode[d.code] = st.ID
		log.Info("staff created", "code", d.code, "name", d.name, "login", d.loginEmail)
	}

	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	subjects, _, err := ac.ListSubjects(ctx, "", httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	section := func(level int, name string) (uuid.UUID, error) {
		for _, c := range classes {
			if c.NumericLevel != level {
				continue
			}
			for _, s := range c.Sections {
				if s.Name == name {
					return s.ID, nil
				}
			}
		}
		return uuid.Nil, fmt.Errorf("class %d section %s not found", level, name)
	}
	subject := func(code string) (uuid.UUID, error) {
		for _, s := range subjects {
			if s.Code == code {
				return s.ID, nil
			}
		}
		return uuid.Nil, fmt.Errorf("subject %s not found", code)
	}

	for _, a := range demoAssignments {
		secID, err := section(a.level, a.section)
		if err != nil {
			return err
		}
		subID, err := subject(a.subject)
		if err != nil {
			return err
		}
		if _, err := sf.CreateAssignment(ctx, staff.AssignmentInput{StaffID: byCode[a.staff], SectionID: secID, SubjectID: subID}); err != nil {
			return fmt.Errorf("assign %s: %w", a.staff, err)
		}
	}
	for _, ct := range demoClassTeachers {
		secID, err := section(ct.level, ct.section)
		if err != nil {
			return err
		}
		if _, err := sf.SetClassTeacher(ctx, secID, byCode[ct.staff], nil); err != nil {
			return fmt.Errorf("class teacher %s: %w", ct.staff, err)
		}
	}
	log.Info("teacher assignments created", "assignments", len(demoAssignments), "class_teachers", len(demoClassTeachers))
	return nil
}
