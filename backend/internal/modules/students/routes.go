package students

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
)

// Permission strings for this module (seeded by migration 000006).
const (
	PermRead  = "students:read"
	PermWrite = "students:write"
)

// Routes mounts the students, guardians and enrollments endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)

		r.Route("/students", func(r chi.Router) {
			r.With(read).Get("/", h.listStudents)
			r.With(write).Post("/admissions", h.admit)
			r.With(write).Post("/import", h.importStudents)
			r.With(read).Get("/import/template", h.importTemplate)

			r.Route("/{id}", func(r chi.Router) {
				r.With(read).Get("/", h.getStudent)
				r.With(write).Put("/", h.updateStudent)
				r.With(write).Delete("/", h.deleteStudent)

				r.With(write).Post("/guardians", h.linkGuardian)
				r.With(write).Delete("/guardians/{guardianId}", h.unlinkGuardian)
				r.With(write).Put("/guardians/{guardianId}/primary", h.setPrimaryGuardian)

				// Student panel S1: the student's login and photo. GET photo has no
				// permission middleware: a student may read their own (the
				// service checks; everyone else needs students:read).
				r.With(write).Post("/account", h.createAccount)
				r.Get("/photo", h.photo)
				r.With(write).Put("/photo", h.setPhoto)
				r.With(write).Delete("/photo", h.deletePhoto)

				r.With(write).Post("/documents", h.uploadDocument)
				r.With(read).Get("/documents/{docId}", h.downloadDocument)
				r.With(write).Delete("/documents/{docId}", h.deleteDocument)
			})
		})

		r.Route("/guardians", func(r chi.Router) {
			r.With(read).Get("/", h.listGuardians)
			r.With(read).Get("/{id}", h.getGuardian)
			r.With(write).Put("/{id}", h.updateGuardian)
			r.With(write).Post("/{id}/account", h.createGuardianAccount)
		})

		r.Route("/enrollments", func(r chi.Router) {
			r.With(write).Post("/promote", h.promote)
			r.With(read).Get("/{id}", h.getEnrollment)
			r.With(write).Put("/{id}", h.updateEnrollment)
		})
	})
}
