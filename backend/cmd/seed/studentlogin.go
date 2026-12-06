package main

import (
	"context"
	"errors"
	"log/slog"

	"github.com/google/uuid"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// The demo student login (Student panel): Rafiq Islam, Class 6-A roll 1.
const (
	demoStudentName     = "Rafiq Islam"
	demoStudentEmail    = "student@dms.edu.bd"
	demoStudentPassword = "Student@12345"
)

// seedStudentLogin gives one demo student a login. Safe to re-run: a student
// who already has one, or a taken email, is skipped.
func seedStudentLogin(ctx context.Context, st students.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	list, _, err := st.ListStudents(ctx, students.ListFilter{Search: demoStudentName}, httpx.Page{Page: 1, PageSize: 1})
	if err != nil {
		return err
	}
	if len(list) == 0 {
		log.Warn("demo student not found, login skipped", "name", demoStudentName)
		return nil
	}
	_, err = st.CreateAccount(ctx, list[0].ID, students.AccountInput{Email: demoStudentEmail, Password: demoStudentPassword})
	switch {
	case errors.Is(err, students.ErrAccountExists), errors.Is(err, authmod.ErrEmailTaken):
		log.Info("student login exists, skipped", "email", demoStudentEmail)
	case err != nil:
		return err
	default:
		log.Info("student login created", "email", demoStudentEmail, "password", demoStudentPassword, "student", demoStudentName)
	}
	return nil
}
