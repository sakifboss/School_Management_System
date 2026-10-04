// Package httpx holds HTTP helpers shared by every module: JSON responses,
// the standard error envelope, pagination and request decoding.
package httpx

import (
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5/middleware"
)

// JSON writes v as a JSON response with the given status code.
func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v == nil {
		return
	}
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("encode json response", "err", err)
	}
}

// NoContent writes a 204 response.
func NoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

type errorEnvelope struct {
	Error *AppError `json:"error"`
}

// Error writes the standard error format:
//
//	{"error": {"code": "...", "message": "...", "details": {}}}
//
// Non-AppError values are logged and reported as a generic 500.
func Error(w http.ResponseWriter, r *http.Request, err error) {
	ae := AsAppError(err)
	if ae.Status >= http.StatusInternalServerError {
		slog.ErrorContext(r.Context(), "request failed",
			"err", err,
			"request_id", middleware.GetReqID(r.Context()),
			"path", r.URL.Path,
		)
	}
	if ae.Details == nil {
		ae = ae.WithDetails(map[string]any{})
	}
	JSON(w, ae.Status, errorEnvelope{Error: ae})
}
