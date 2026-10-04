package httpx

import (
	"errors"
	"net/http"
)

// Error codes shared by all modules. Modules may define their own codes too.
const (
	CodeBadRequest    = "bad_request"
	CodeValidation    = "validation_failed"
	CodeUnauthorized  = "unauthorized"
	CodeForbidden     = "forbidden"
	CodeNotFound      = "not_found"
	CodeConflict      = "conflict"
	CodeInternal      = "internal_error"
	CodeUnavailable   = "service_unavailable"
	CodeTooLarge      = "payload_too_large"
	CodeUnsupportedMT = "unsupported_media_type"
)

// AppError is an error that knows how it should be shown to API clients.
// Services return these (or wrap them); handlers turn them into JSON.
type AppError struct {
	Status  int            `json:"-"`
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Details map[string]any `json:"details"`
}

func (e *AppError) Error() string { return e.Code + ": " + e.Message }

// NewError builds an AppError with empty details.
func NewError(status int, code, message string) *AppError {
	return &AppError{Status: status, Code: code, Message: message, Details: map[string]any{}}
}

// WithDetails returns a copy of the error carrying extra details.
func (e *AppError) WithDetails(d map[string]any) *AppError {
	cp := *e
	cp.Details = d
	return &cp
}

// Common errors.
var (
	ErrNotFound     = NewError(http.StatusNotFound, CodeNotFound, "resource not found")
	ErrUnauthorized = NewError(http.StatusUnauthorized, CodeUnauthorized, "authentication required")
	ErrForbidden    = NewError(http.StatusForbidden, CodeForbidden, "you do not have permission to do this")
	ErrInternal     = NewError(http.StatusInternalServerError, CodeInternal, "something went wrong")
)

// AsAppError extracts an *AppError from err (even if wrapped with %w).
// Unknown errors become a generic 500 so internals never leak to clients.
func AsAppError(err error) *AppError {
	var ae *AppError
	if errors.As(err, &ae) {
		return ae
	}
	return ErrInternal
}
