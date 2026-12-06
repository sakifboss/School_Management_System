// Command seed loads demo data for local development and manual testing.
// It is idempotent: running it again skips anything that already exists.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/config"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/logger"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
)

type demoUser struct {
	email, password, name, role string
}

type demoSchool struct {
	name, code, address, phone string
	users                      []demoUser
}

// Two schools so tenant isolation can be checked by hand.
var schools = []demoSchool{
	{
		name: "Dhaka Model School", code: "dms", address: "Mirpur 10, Dhaka", phone: "+8801700000001",
		users: []demoUser{
			{"admin@dms.edu.bd", "Admin@12345", "Rahim Uddin", "school_admin"},
			{"teacher@dms.edu.bd", "Teacher@12345", "Karim Hossain", "teacher"},
			{"accountant@dms.edu.bd", "Accountant@12345", "Nasrin Akter", "accountant"},
		},
	},
	{
		name: "Chattogram Ideal School", code: "cis", address: "Agrabad, Chattogram", phone: "+8801700000002",
		users: []demoUser{
			{"admin@cis.edu.bd", "Admin@12345", "Fatema Begum", "school_admin"},
		},
	},
}

func main() {
	if err := run(); err != nil {
		slog.Error("seed failed", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logger.New(cfg.AppEnv, cfg.LogLevel)
	ctx := context.Background()

	pool, err := db.NewPool(ctx, cfg.DatabaseURL, 2)
	if err != nil {
		return err
	}
	defer pool.Close()

	tokens, err := auth.NewTokenIssuer(cfg.JWTSecret, cfg.AccessTokenTTL)
	if err != nil {
		return err
	}
	svc := authmod.NewService(authmod.Deps{
		Pool:     pool,
		Hasher:   auth.NewPasswordHasher(cfg.BcryptCost),
		Tokens:   tokens,
		Notifier: authmod.ConsoleNotifier{Log: log},
		Config:   authmod.Config{RefreshTTL: cfg.RefreshTokenTTL, ResetTTL: cfg.ResetTokenTTL},
		Logger:   log,
	})

	academicsSvc := academics.NewService(pool)
	store, err := storage.NewLocal(cfg.StorageDir)
	if err != nil {
		return err
	}
	studentsSvc := students.NewService(pool, academicsSvc, store, students.WithAccounts(svc))
	staffSvc := staff.NewService(pool, academicsSvc, svc)
	attendanceSvc := attendance.NewService(pool, academicsSvc, studentsSvc, staffSvc)
	examsSvc := exams.NewService(exams.Deps{Pool: pool, Academics: academicsSvc, Students: studentsSvc, Scope: staffSvc})
	feesSvc := fees.NewService(fees.Deps{Pool: pool, Academics: academicsSvc, Students: studentsSvc})
	noticesSvc := notices.NewService(notices.Deps{Pool: pool, Academics: academicsSvc, Scope: staffSvc, Store: store})
	timetableSvc := timetable.NewService(timetable.Deps{Pool: pool, Academics: academicsSvc, Staff: staffSvc})
	eventsSvc := events.NewService(events.Deps{Pool: pool})
	emergencySvc := emergency.NewService(pool)

	for i, ds := range schools {
		schoolID, err := ensureSchool(ctx, svc, ds)
		if err != nil {
			return err
		}
		// Logins first: the staff seed links staff records to them (on an empty
		// database they must exist before seedStaff runs).
		for _, du := range ds.users {
			_, err := svc.CreateUser(ctx, authmod.CreateUserInput{
				SchoolID: &schoolID, Email: du.email, Password: du.password, FullName: du.name, Roles: []string{du.role},
			})
			switch {
			case errors.Is(err, authmod.ErrEmailTaken):
				log.Info("user exists, skipped", "email", du.email)
			case err != nil:
				return fmt.Errorf("create user %s: %w", du.email, err)
			default:
				log.Info("user created", "email", du.email, "password", du.password, "role", du.role)
			}
		}
		// Full academic structure only for the first demo school; the second
		// stays empty so tenant isolation is easy to see by hand.
		if i == 0 {
			if err := seedAcademics(ctx, academicsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed academics: %w", err)
			}
			if err := seedStudents(ctx, academicsSvc, studentsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed students: %w", err)
			}
			if err := seedStudentLogin(ctx, studentsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed student login: %w", err)
			}
			if err := seedGuardianLogin(ctx, studentsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed parent login: %w", err)
			}
			if err := seedStaff(ctx, academicsSvc, svc, staffSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed staff: %w", err)
			}
			if err := seedAttendance(ctx, academicsSvc, studentsSvc, attendanceSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed attendance: %w", err)
			}
			if err := seedExams(ctx, academicsSvc, studentsSvc, examsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed exams: %w", err)
			}
			if err := seedFees(ctx, academicsSvc, feesSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed fees: %w", err)
			}
			if err := seedNotices(ctx, academicsSvc, noticesSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed notices: %w", err)
			}
			if err := seedTimetable(ctx, staffSvc, timetableSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed timetable: %w", err)
			}
			if err := seedEvents(ctx, eventsSvc, schoolID, log); err != nil {
				return fmt.Errorf("seed events: %w", err)
			}
			if err := seedEmergency(ctx, emergencySvc, schoolID, ds.phone, log); err != nil {
				return fmt.Errorf("seed emergency contacts: %w", err)
			}
		}
	}
	log.Info("seed complete")
	return nil
}

func ensureSchool(ctx context.Context, svc authmod.Service, ds demoSchool) (uuid.UUID, error) {
	existing, err := svc.GetSchoolByCode(ctx, ds.code)
	if err == nil {
		slog.Info("school exists, skipped", "code", ds.code)
		return existing.ID, nil
	}
	if !errors.Is(err, httpx.ErrNotFound) {
		return uuid.Nil, fmt.Errorf("find school %s: %w", ds.code, err)
	}
	sc, err := svc.CreateSchool(ctx, authmod.CreateSchoolInput{
		Name: ds.name, Code: ds.code, Address: ds.address, Phone: ds.phone,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("create school %s: %w", ds.code, err)
	}
	slog.Info("school created", "code", ds.code, "name", ds.name)
	return sc.ID, nil
}
