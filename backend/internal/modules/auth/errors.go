package auth

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Errors returned by the auth service. Messages are deliberately vague where
// detail would help an attacker (e.g. which part of a login was wrong).
var (
	ErrInvalidCredentials = httpx.NewError(http.StatusUnauthorized, "invalid_credentials", "email or password is incorrect")
	ErrAccountDisabled    = httpx.NewError(http.StatusForbidden, "account_disabled", "this account is disabled")
	ErrInvalidRefresh     = httpx.NewError(http.StatusUnauthorized, "invalid_refresh_token", "session expired, please log in again")
	ErrInvalidResetToken  = httpx.NewError(http.StatusBadRequest, "invalid_reset_token", "reset link is invalid or has expired")
	ErrWrongPassword      = httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
				WithDetails(map[string]any{"current_password": "is incorrect"})
	ErrSamePassword = httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
			WithDetails(map[string]any{"new_password": "must be different from the current password"}) //nolint:gosec // G101 false positive: a field name, not a credential
	ErrEmailTaken = httpx.NewError(http.StatusConflict, "email_taken", "a user with this email already exists")
)
