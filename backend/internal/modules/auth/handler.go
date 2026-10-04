package auth

import (
	"net/http"
	"time"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// RefreshCookieName is the httpOnly cookie holding the refresh token.
const RefreshCookieName = "refresh_token"

// refreshCookiePath limits the cookie to auth endpoints, so it is not sent
// with every API call.
const refreshCookiePath = "/api/v1/auth"

// CookieConfig controls the refresh cookie.
type CookieConfig struct {
	Secure bool
}

// Handler turns HTTP requests into service calls (CLAUDE.md rule 2):
// parse + validate -> call service -> map to DTO. No business logic here.
type Handler struct {
	svc    Service
	cookie CookieConfig
	now    func() time.Time
}

// NewHandler builds the HTTP handler for the auth module.
func NewHandler(svc Service, cookie CookieConfig) *Handler {
	return &Handler{svc: svc, cookie: cookie, now: time.Now}
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	meta := httpx.MetaFrom(r.Context())
	sess, err := h.svc.Login(r.Context(), LoginInput{
		Email: req.Email, Password: req.Password, UserAgent: meta.UserAgent, IP: meta.IP,
	})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	h.setRefreshCookie(w, sess)
	httpx.JSON(w, http.StatusOK, toTokenResponse(sess, h.now()))
}

func (h *Handler) refresh(w http.ResponseWriter, r *http.Request) {
	sess, err := h.svc.Refresh(r.Context(), readCookie(r))
	if err != nil {
		h.clearRefreshCookie(w)
		httpx.Error(w, r, err)
		return
	}
	h.setRefreshCookie(w, sess)
	httpx.JSON(w, http.StatusOK, toTokenResponse(sess, h.now()))
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Logout(r.Context(), readCookie(r)); err != nil {
		httpx.Error(w, r, err)
		return
	}
	h.clearRefreshCookie(w)
	httpx.NoContent(w)
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	m, err := h.svc.Me(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toMeResponse(m))
}

func (h *Handler) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var req forgotPasswordRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.ForgotPassword(r.Context(), req.Email); err != nil {
		httpx.Error(w, r, err)
		return
	}
	// Same response whether or not the email exists.
	httpx.JSON(w, http.StatusAccepted, messageResponse{Message: "If that email is registered, a reset link has been sent."})
}

func (h *Handler) resetPassword(w http.ResponseWriter, r *http.Request) {
	var req resetPasswordRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.ResetPassword(r.Context(), req.Token, req.NewPassword); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	var req changePasswordRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.ChangePassword(r.Context(), req.CurrentPassword, req.NewPassword, readCookie(r)); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func readCookie(r *http.Request) string {
	c, err := r.Cookie(RefreshCookieName)
	if err != nil {
		return ""
	}
	return c.Value
}

func (h *Handler) setRefreshCookie(w http.ResponseWriter, s Session) {
	//nolint:gosec // G124: Secure comes from COOKIE_SECURE (true in production, false only for local HTTP)
	http.SetCookie(w, &http.Cookie{
		Name:     RefreshCookieName,
		Value:    s.RefreshToken,
		Path:     refreshCookiePath,
		Expires:  s.RefreshExpiresAt,
		MaxAge:   int(time.Until(s.RefreshExpiresAt).Seconds()),
		HttpOnly: true, // JavaScript can't read it, so XSS can't steal it
		Secure:   h.cookie.Secure,
		SameSite: http.SameSiteLaxMode, // not sent on cross-site POSTs (CSRF)
	})
}

func (h *Handler) clearRefreshCookie(w http.ResponseWriter) {
	//nolint:gosec // G124: Secure comes from COOKIE_SECURE (true in production, false only for local HTTP)
	http.SetCookie(w, &http.Cookie{
		Name:     RefreshCookieName,
		Value:    "",
		Path:     refreshCookiePath,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.cookie.Secure,
		SameSite: http.SameSiteLaxMode,
	})
}
