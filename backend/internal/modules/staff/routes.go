package staff

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
)

// Permission strings for this module (seeded by migration 000007).
const (
	PermRead  = "staff:read"
	PermWrite = "staff:write"
)

// Routes mounts the staff, assignment and class-teacher endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)

		r.Route("/staff", func(r chi.Router) {
			r.With(read).Get("/", h.listStaff)
			r.With(write).Post("/", h.createStaff)
			// Self-service: any logged-in staff member can see their own
			// record and duties ("my classes"), so no extra permission.
			r.Get("/me", h.me)
			r.Put("/me", h.updateMe)
			r.Put("/me/photo", h.setMyPhoto)
			r.Delete("/me/photo", h.deleteMyPhoto)
			r.With(read).Get("/{id}", h.getStaff)
			// The service checks: staff:read sees anyone's photo, others only their own.
			r.Get("/{id}/photo", h.photo)
			r.With(write).Put("/{id}/photo", h.setPhoto)
			r.With(write).Delete("/{id}/photo", h.deletePhoto)
			r.With(write).Put("/{id}", h.updateStaff)
			r.With(write).Delete("/{id}", h.deleteStaff)
			r.With(write).Post("/{id}/account", h.createAccount)
		})

		r.Route("/teacher-assignments", func(r chi.Router) {
			r.With(read).Get("/", h.listAssignments)
			r.With(write).Post("/", h.createAssignment)
			r.With(write).Delete("/{id}", h.deleteAssignment)
			r.With(write).Put("/sections/{sectionId}", h.setSectionAssignments)
		})

		r.Route("/class-teachers", func(r chi.Router) {
			r.With(read).Get("/", h.listClassTeachers)
			r.With(write).Put("/{sectionId}", h.setClassTeacher)
			r.With(write).Delete("/{sectionId}", h.removeClassTeacher)
		})
	})
}
