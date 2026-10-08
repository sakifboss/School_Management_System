package main

import (
	"context"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedNotices puts a few notices on the board: one for everyone (pinned),
// one for teachers only, one for Class 9, one for guardians and the
// accounts office, and one scheduled for next week.
func seedNotices(ctx context.Context, ac academics.Service, ns notices.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	// The seed acts as a "system" manager (uuid.Nil = no created_by).
	ctx = auth.WithPrincipal(ctx, &auth.Principal{SchoolID: &schoolID, Permissions: []string{notices.PermRead, notices.PermWrite}})
	_, n, err := ns.ListNotices(ctx, notices.ListFilter{}, httpx.Page{Page: 1, PageSize: 1})
	if err != nil {
		return err
	}
	if n > 0 {
		log.Info("notices exist, skipped", "notices", n)
		return nil
	}

	var class9 *uuid.UUID
	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	for _, c := range classes {
		if c.NumericLevel == 9 {
			class9 = &c.ID
		}
	}

	now := time.Now()
	in2weeks := now.AddDate(0, 0, 14)
	nextWeek := now.AddDate(0, 0, 7)
	items := []notices.NoticeInput{
		{Title: "বার্ষিক ক্রীড়া প্রতিযোগিতা · Annual Sports Day", Pinned: true,
			Body: "Annual sports day will be held on the school field. All students must attend in sports uniform."},
		{Title: "Half-yearly marks entry deadline", AudienceRoles: []string{"teacher"}, ExpiresAt: &in2weeks,
			Body: "Please finish entering half-yearly marks for your subjects within two weeks."},
		{Title: "SSC registration documents", ClassID: class9,
			Body: "Class 9 students: submit birth certificate and two passport photos to the office."},
		{Title: "Monthly fee: last date is the 10th", AudienceRoles: []string{"guardian", "accountant"},
			Body: "Monthly tuition must be paid by the 10th of each month. Late payments are recorded as due."},
		{Title: "শীতকালীন ছুটি · Winter vacation", PublishAt: &nextWeek,
			Body: "The school will remain closed for winter vacation. Classes resume on the first working day of January."},
	}
	for _, in := range items {
		if _, err := ns.CreateNotice(ctx, in); err != nil {
			return err
		}
	}
	log.Info("notices seeded", "notices", len(items))
	return nil
}
