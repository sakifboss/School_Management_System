package auth

import (
	"net/http"

	"github.com/go-chi/chi/v5"
)

// Routes mounts the auth endpoints under the /api/v1 router.
//
// authn is the Authenticate middleware. /me and /auth/change-password are
// self-service: any logged-in user may call them for their own account, so
// they need authentication but no extra permission. The other auth endpoints
// are public by nature (you can't hold a permission before logging in).
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	r.Route("/auth", func(r chi.Router) {
		r.Post("/login", h.login)
		r.Post("/refresh", h.refresh)
		r.Post("/logout", h.logout)
		r.Post("/forgot-password", h.forgotPassword)
		r.Post("/reset-password", h.resetPassword)
		r.With(authn).Post("/change-password", h.changePassword)
	})
	r.With(authn).Get("/me", h.me)
}
