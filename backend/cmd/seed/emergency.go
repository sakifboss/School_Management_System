package main

import (
	"context"
	"log/slog"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// seedEmergency adds the demo school's own office number. The country-wide
// numbers (999, 1098, 109) are built into the API; local numbers (thana,
// hospital, fire station) are left for the office to add and check, since
// a wrong emergency number is worse than none.
func seedEmergency(ctx context.Context, em emergency.Service, schoolID uuid.UUID, officePhone string, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	// A "system" manager, like the events seed (uuid.Nil = no actor).
	ctx = auth.WithPrincipal(ctx, &auth.Principal{SchoolID: &schoolID, Permissions: []string{emergency.PermRead, emergency.PermWrite}})
	l, err := em.List(ctx)
	if err != nil {
		return err
	}
	if len(l.School) > 0 {
		log.Info("emergency contacts exist, skipped", "count", len(l.School))
		return nil
	}
	if _, err := em.CreateContact(ctx, emergency.Input{
		Name: "School office", NameBn: "স্কুল অফিস", Phone: officePhone, Category: "school", Notes: "Sat–Thu, 8 am – 4 pm",
	}); err != nil {
		return err
	}
	log.Info("emergency contacts seeded", "school_office", officePhone)
	return nil
}
