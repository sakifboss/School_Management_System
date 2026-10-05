package academics

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
)

// Permission strings for this module (seeded by migration 000005).
const (
	PermRead  = "academics:read"
	PermWrite = "academics:write"
)

// Routes mounts the academics endpoints under /api/v1. Every route needs a
// logged-in user (authn) plus academics:read or academics:write.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)

		r.Route("/academic-years", func(r chi.Router) {
			r.With(read).Get("/", h.listYears)
			r.With(write).Post("/", h.createYear)
			r.With(read).Get("/active", h.getActiveYear)
			r.With(read).Get("/{id}", h.getYear)
			r.With(write).Put("/{id}", h.updateYear)
			r.With(write).Delete("/{id}", h.deleteYear)
			r.With(write).Post("/{id}/activate", h.activateYear)
		})

		r.Route("/classes", func(r chi.Router) {
			r.With(read).Get("/", h.listClasses)
			r.With(write).Post("/", h.createClass)
			r.With(read).Get("/{id}", h.getClass)
			r.With(write).Put("/{id}", h.updateClass)
			r.With(write).Delete("/{id}", h.deleteClass)
			r.With(read).Get("/{id}/sections", h.listSections)
			r.With(write).Post("/{id}/sections", h.createSection)
			r.With(read).Get("/{id}/subjects", h.listClassSubjects)
			r.With(write).Put("/{id}/subjects", h.setClassSubjects)
		})

		r.Route("/sections", func(r chi.Router) {
			r.With(read).Get("/{id}", h.getSection)
			r.With(write).Put("/{id}", h.updateSection)
			r.With(write).Delete("/{id}", h.deleteSection)
		})

		r.Route("/subjects", func(r chi.Router) {
			r.With(read).Get("/", h.listSubjects)
			r.With(write).Post("/", h.createSubject)
			r.With(read).Get("/{id}", h.getSubject)
			r.With(write).Put("/{id}", h.updateSubject)
			r.With(write).Delete("/{id}", h.deleteSubject)
		})
	})
}
