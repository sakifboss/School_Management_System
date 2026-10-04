package httpx

import (
	"context"
	"net"
	"net/http"

	"github.com/go-chi/chi/v5/middleware"
)

// RequestMeta is client information that services may need (for audit logs
// and session records) without depending on net/http (CLAUDE.md rule 2).
type RequestMeta struct {
	IP        string
	UserAgent string
	RequestID string
}

type metaKey struct{}

// WithRequestMeta is middleware that stores RequestMeta in the context.
// It must run after chi's RequestID middleware.
func WithRequestMeta(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			ip = r.RemoteAddr
		}
		ua := r.UserAgent()
		if len(ua) > 512 {
			ua = ua[:512]
		}
		m := RequestMeta{IP: ip, UserAgent: ua, RequestID: middleware.GetReqID(r.Context())}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), metaKey{}, m)))
	})
}

// MetaFrom returns the RequestMeta stored in ctx (zero value if absent,
// e.g. in background jobs or tests).
func MetaFrom(ctx context.Context) RequestMeta {
	m, _ := ctx.Value(metaKey{}).(RequestMeta)
	return m
}
