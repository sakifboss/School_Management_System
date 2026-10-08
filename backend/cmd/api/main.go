// Command api runs the School Management System HTTP API.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/dashboard"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/config"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/logger"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
)

func main() {
	// main only reports errors; all real work happens in run() so that
	// deferred cleanups execute before the process exits.
	if err := run(); err != nil {
		slog.Error("api stopped with error", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logger.New(cfg.AppEnv, cfg.LogLevel)

	// ctx is cancelled on Ctrl+C or SIGTERM (what Docker sends on stop).
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.NewPool(ctx, cfg.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		return err
	}
	defer pool.Close()

	redisOpts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return fmt.Errorf("parse redis url: %w", err)
	}
	rdb := redis.NewClient(redisOpts)
	defer func() { _ = rdb.Close() }()

	// ---- platform services shared by modules
	tokens, err := auth.NewTokenIssuer(cfg.JWTSecret, cfg.AccessTokenTTL)
	if err != nil {
		return fmt.Errorf("token issuer: %w", err)
	}
	hasher := auth.NewPasswordHasher(cfg.BcryptCost)

	// ---- modules
	authSvc := authmod.NewService(authmod.Deps{
		Pool:     pool,
		Hasher:   hasher,
		Tokens:   tokens,
		Notifier: authmod.ConsoleNotifier{Log: log},
		Config: authmod.Config{
			RefreshTTL: cfg.RefreshTokenTTL,
			ResetTTL:   cfg.ResetTokenTTL,
			ResetURL:   cfg.FrontendURL + "/reset-password",
		},
		Logger: log,
	})
	authHandler := authmod.NewHandler(authSvc, authmod.CookieConfig{Secure: cfg.CookieSecure})

	store, err := storage.NewLocal(cfg.StorageDir)
	if err != nil {
		return err
	}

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
	staffSvc = staff.NewService(pool, academicsSvc, authSvc)
	// Teachers only see students of their own sections (staff decides which).
	studentsSvc = students.NewService(pool, academicsSvc, store, students.WithSectionScope(staffSvc))

	academicsHandler := academics.NewHandler(academicsSvc)
	studentsHandler := students.NewHandler(studentsSvc)
	staffHandler := staff.NewHandler(staffSvc)
	attendanceSvc := attendance.NewService(pool, academicsSvc, studentsSvc, staffSvc)
	attendanceHandler := attendance.NewHandler(attendanceSvc)

	var pdfRenderer exams.PDFRenderer
	if cfg.ChromeURL != "" {
		pdfRenderer = pdf.NewChrome(cfg.ChromeURL)
	}
	examsSvc := exams.NewService(exams.Deps{
		Pool: pool, Academics: academicsSvc, Students: studentsSvc, Scope: staffSvc, PDF: pdfRenderer,
		Schools: exams.SchoolsFunc(func(ctx context.Context) (exams.SchoolInfo, error) {
			sc, err := authSvc.CurrentSchool(ctx)
			return exams.SchoolInfo{Name: sc.Name, Address: sc.Address, Phone: sc.Phone}, err
		}),
	})
	examsHandler := exams.NewHandler(examsSvc)

	feesSvc := fees.NewService(fees.Deps{
		Pool: pool, Academics: academicsSvc, Students: studentsSvc, PDF: pdfRenderer,
		Schools: fees.SchoolsFunc(func(ctx context.Context) (fees.SchoolInfo, error) {
			sc, err := authSvc.CurrentSchool(ctx)
			return fees.SchoolInfo{Name: sc.Name, Address: sc.Address, Phone: sc.Phone}, err
		}),
	})
	feesHandler := fees.NewHandler(feesSvc)

	noticesSvc := notices.NewService(notices.Deps{Pool: pool, Academics: academicsSvc, Scope: staffSvc, Store: store})
	noticesHandler := notices.NewHandler(noticesSvc)
	dashboardHandler := dashboard.NewHandler(dashboard.NewService(dashboard.Deps{
		Students: studentsSvc, Staff: staffSvc, Attendance: attendanceSvc, Exams: examsSvc, Fees: feesSvc, Notices: noticesSvc,
	}))

	// authn verifies the access token and loads the caller's permissions.
	authn := auth.Authenticate(tokens, authSvc)

	handler := server.NewRouter(server.Deps{
		Logger:          log,
		FrontendOrigins: cfg.FrontendOrigins,
		EnableDocs:      cfg.IsDev(),
		ReadyChecks: map[string]server.Pinger{
			"postgres": pool,
			"redis":    server.PingFunc(func(ctx context.Context) error { return rdb.Ping(ctx).Err() }),
		},
		APIRoutes: []func(chi.Router){
			func(r chi.Router) { authHandler.Routes(r, authn) },
			func(r chi.Router) { academicsHandler.Routes(r, authn) },
			func(r chi.Router) { studentsHandler.Routes(r, authn) },
			func(r chi.Router) { staffHandler.Routes(r, authn) },
			func(r chi.Router) { attendanceHandler.Routes(r, authn) },
			func(r chi.Router) { examsHandler.Routes(r, authn) },
			func(r chi.Router) { feesHandler.Routes(r, authn) },
			func(r chi.Router) { noticesHandler.Routes(r, authn) },
			func(r chi.Router) { dashboardHandler.Routes(r, authn) },
		},
	})

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      90 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// ListenAndServe blocks, so it runs in its own goroutine. Its result is
	// sent on a buffered channel so the goroutine never leaks if nobody reads.
	errCh := make(chan error, 1)
	go func() {
		log.Info("api listening", "addr", cfg.HTTPAddr, "env", cfg.AppEnv, "docs", cfg.IsDev())
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			return fmt.Errorf("http server: %w", err)
		}
	case <-ctx.Done():
		log.Info("shutdown signal received")
	}

	// Graceful shutdown: stop accepting new connections and give in-flight
	// requests up to ShutdownTimeout to finish.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("graceful shutdown: %w", err)
	}
	log.Info("api stopped cleanly")
	return nil
}
