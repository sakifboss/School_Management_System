// Package app wires every module into one http.Handler. cmd/api uses it to
// serve, and the end-to-end test uses it to drive the exact same router.
package app

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/dashboard"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/parentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
)

// PDFRenderer turns HTML into PDF bytes (headless Chrome); nil disables PDFs.
type PDFRenderer interface {
	RenderPDF(ctx context.Context, html string) ([]byte, error)
}

// Options are the platform pieces the modules need.
type Options struct {
	Pool   *pgxpool.Pool
	Logger *slog.Logger
	Tokens *auth.TokenIssuer
	Hasher *auth.PasswordHasher
	Store  storage.Storage
	PDF    PDFRenderer
	Clock  func() time.Time // nil = time.Now; tests pin "today"
	Reset  authmod.ResetNotifier

	RefreshTTL      time.Duration
	ResetTTL        time.Duration
	FrontendURL     string
	FrontendOrigins []string
	CookieSecure    bool
	EnableDocs      bool
	ReadyChecks     map[string]server.Pinger
}

// NewRouter builds every module and returns the root handler.
func NewRouter(o Options) http.Handler {
	pool := o.Pool
	reset := o.Reset
	if reset == nil {
		reset = authmod.ConsoleNotifier{Log: o.Logger}
	}
	authSvc := authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: o.Hasher, Tokens: o.Tokens, Notifier: reset, Logger: o.Logger,
		Config: authmod.Config{RefreshTTL: o.RefreshTTL, ResetTTL: o.ResetTTL, ResetURL: o.FrontendURL + "/reset-password"},
	})

	// academics is used by students and staff, and asks them in turn whether
	// a section or year is still in use before deleting it. The closures read
	// studentsSvc/staffSvc when called (after they are assigned), which
	// breaks the construction cycle.
	var (
		studentsSvc students.Service
		staffSvc    staff.Service
	)
	academicsSvc := academics.NewService(pool, academics.WithUsageChecker(academics.UsageFuncs{
		Section: func(ctx context.Context, id uuid.UUID) (bool, error) {
			if used, err := studentsSvc.SectionInUse(ctx, id); err != nil || used {
				return used, err
			}
			return staffSvc.SectionInUse(ctx, id)
		},
		Year: func(ctx context.Context, id uuid.UUID) (bool, error) { return studentsSvc.AcademicYearInUse(ctx, id) },
	}))
	staffSvc = staff.NewService(pool, academicsSvc, authSvc, staff.WithStore(o.Store))
	// Teachers only see students of their own sections (staff decides which).
	// Sections a caller works with: staff from their duties, a student their
	// own section (Student panel), a guardian their children's sections
	// (Parents panel). The students service is resolved when
	// the scope is asked, because it is built with this scope.
	scope := studentportal.Scope{
		Staff:    staffSvc,
		Students: func() studentportal.ScopeStudents { return studentsSvc },
	}
	studentsSvc = students.NewService(pool, academicsSvc, o.Store,
		students.WithSectionScope(scope), students.WithAccounts(authSvc))

	var attOpts []attendance.Option
	if o.Clock != nil {
		attOpts = append(attOpts, attendance.WithClock(o.Clock))
	}
	attendanceSvc := attendance.NewService(pool, academicsSvc, studentsSvc, staffSvc, attOpts...)

	// A nil interface must stay nil: wrapping a nil PDFRenderer in another
	// interface type would make it non-nil and break "PDF disabled" checks.
	var examsPDF exams.PDFRenderer
	var feesPDF fees.PDFRenderer
	var timetablePDF timetable.PDFRenderer
	if o.PDF != nil {
		examsPDF, feesPDF, timetablePDF = o.PDF, o.PDF, o.PDF
	}
	examsSvc := exams.NewService(exams.Deps{
		Pool: pool, Academics: academicsSvc, Students: studentsSvc, Scope: staffSvc, PDF: examsPDF,
		Schools: exams.SchoolsFunc(func(ctx context.Context) (exams.SchoolInfo, error) {
			sc, err := authSvc.CurrentSchool(ctx)
			return exams.SchoolInfo{Name: sc.Name, Address: sc.Address, Phone: sc.Phone}, err
		}),
	})
	feesSvc := fees.NewService(fees.Deps{
		Pool: pool, Academics: academicsSvc, Students: studentsSvc, PDF: feesPDF, Now: o.Clock,
		Schools: fees.SchoolsFunc(func(ctx context.Context) (fees.SchoolInfo, error) {
			sc, err := authSvc.CurrentSchool(ctx)
			return fees.SchoolInfo{Name: sc.Name, Address: sc.Address, Phone: sc.Phone}, err
		}),
	})
	timetableSvc := timetable.NewService(timetable.Deps{
		Pool: pool, Academics: academicsSvc, Staff: staffSvc, PDF: timetablePDF,
		Schools: func(ctx context.Context) (timetable.SchoolInfo, error) {
			sc, err := authSvc.CurrentSchool(ctx)
			return timetable.SchoolInfo{Name: sc.Name, Address: sc.Address, Phone: sc.Phone}, err
		},
	})
	noticesSvc := notices.NewService(notices.Deps{Pool: pool, Academics: academicsSvc, Scope: scope, Store: o.Store, Now: o.Clock})
	eventsSvc := events.NewService(events.Deps{Pool: pool, Now: o.Clock})
	activitySvc := activity.NewService(pool, authSvc)
	dashboardSvc := dashboard.NewService(dashboard.Deps{
		Academics: academicsSvc, Events: eventsSvc, Activity: activitySvc,
		Students: studentsSvc, Staff: staffSvc, Attendance: attendanceSvc, Exams: examsSvc, Fees: feesSvc, Notices: noticesSvc,
		Timetable: timetableSvc, Now: o.Clock,
	})

	studentPortalSvc := studentportal.NewService(studentportal.Deps{
		Students: studentsSvc, Academics: academicsSvc, Attendance: attendanceSvc,
		Timetable: timetableSvc, Notices: noticesSvc, Events: eventsSvc, Now: o.Clock,
	})

	authHandler := authmod.NewHandler(authSvc, authmod.CookieConfig{Secure: o.CookieSecure})
	academicsHandler := academics.NewHandler(academicsSvc)
	studentsHandler := students.NewHandler(studentsSvc)
	staffHandler := staff.NewHandler(staffSvc)
	attendanceHandler := attendance.NewHandler(attendanceSvc)
	examsHandler := exams.NewHandler(examsSvc)
	feesHandler := fees.NewHandler(feesSvc)
	noticesHandler := notices.NewHandler(noticesSvc)
	timetableHandler := timetable.NewHandler(timetableSvc)
	dashboardHandler := dashboard.NewHandler(dashboardSvc)
	eventsHandler := events.NewHandler(eventsSvc)
	emergencyHandler := emergency.NewHandler(emergency.NewService(pool))
	activityHandler := activity.NewHandler(activitySvc)
	studentPortalHandler := studentportal.NewHandler(studentPortalSvc)
	// The Parents panel shows a linked child the same pages the Student panel builds.
	parentPortalHandler := parentportal.NewHandler(parentportal.NewService(parentportal.Deps{
		Students: studentsSvc, Pages: studentPortalSvc, Exams: examsSvc, Fees: feesSvc, Notices: noticesSvc, Now: o.Clock,
	}))

	// authn verifies the access token and loads the caller's permissions.
	authn := auth.Authenticate(o.Tokens, authSvc)

	return server.NewRouter(server.Deps{
		Logger:          o.Logger,
		FrontendOrigins: o.FrontendOrigins,
		EnableDocs:      o.EnableDocs,
		ReadyChecks:     o.ReadyChecks,
		APIRoutes: []func(chi.Router){
			func(r chi.Router) { authHandler.Routes(r, authn) },
			func(r chi.Router) { academicsHandler.Routes(r, authn) },
			func(r chi.Router) { studentsHandler.Routes(r, authn) },
			func(r chi.Router) { staffHandler.Routes(r, authn) },
			func(r chi.Router) { attendanceHandler.Routes(r, authn) },
			func(r chi.Router) { examsHandler.Routes(r, authn) },
			func(r chi.Router) { feesHandler.Routes(r, authn) },
			func(r chi.Router) { noticesHandler.Routes(r, authn) },
			func(r chi.Router) { timetableHandler.Routes(r, authn) },
			func(r chi.Router) { dashboardHandler.Routes(r, authn) },
			func(r chi.Router) { eventsHandler.Routes(r, authn) },
			func(r chi.Router) { emergencyHandler.Routes(r, authn) },
			func(r chi.Router) { activityHandler.Routes(r, authn) },
			func(r chi.Router) { studentPortalHandler.Routes(r, authn) },
			func(r chi.Router) { parentPortalHandler.Routes(r, authn) },
		},
	})
}
