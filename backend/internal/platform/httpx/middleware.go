package httpx

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"time"

	"github.com/go-chi/chi/v5/middleware"
)

// Recoverer catches panics in handlers, logs the stack trace and returns the
// standard 500 JSON error instead of crashing the server.
func Recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			// recover() only works inside a deferred function.
			if rec := recover(); rec != nil {
				if err, ok := rec.(error); ok && errors.Is(err, http.ErrAbortHandler) {
					panic(rec) // let net/http handle deliberate aborts
				}
				slog.ErrorContext(r.Context(), "panic recovered",
					"panic", fmt.Sprint(rec),
					"request_id", middleware.GetReqID(r.Context()),
					"stack", string(debug.Stack()),
				)
				Error(w, r, ErrInternal)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// RequestLogger logs one line per request with status, duration and request ID.
func RequestLogger(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			// WrapResponseWriter records the status code and bytes written.
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)

			level := slog.LevelInfo
			switch {
			case ww.Status() >= 500:
				level = slog.LevelError
			case ww.Status() >= 400:
				level = slog.LevelWarn
			}
			log.LogAttrs(r.Context(), level, "http request",
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", ww.Status()),
				slog.Int("bytes", ww.BytesWritten()),
				slog.Duration("duration", time.Since(start)),
				slog.String("request_id", middleware.GetReqID(r.Context())),
				slog.String("remote_ip", r.RemoteAddr),
			)
		})
	}
}

// NotFound and MethodNotAllowed keep 404/405 responses in the standard format.
func NotFound(w http.ResponseWriter, r *http.Request) {
	Error(w, r, NewError(http.StatusNotFound, CodeNotFound, "route not found"))
}

func MethodNotAllowed(w http.ResponseWriter, r *http.Request) {
	Error(w, r, NewError(http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed"))
}
