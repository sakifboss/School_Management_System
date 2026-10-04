package auth_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
)

// api drives the real router (all middleware included) against a real DB.
type api struct {
	t *testing.T
	h http.Handler
}

type resp struct {
	*httptest.ResponseRecorder
}

func (r resp) json(t *testing.T) map[string]any {
	t.Helper()
	var m map[string]any
	require.NoError(t, json.Unmarshal(r.Body.Bytes(), &m), r.Body.String())
	return m
}

func (r resp) refreshCookie() *http.Cookie {
	for _, c := range r.Result().Cookies() {
		if c.Name == auth.RefreshCookieName {
			return c
		}
	}
	return nil
}

func (r resp) errCode(t *testing.T) string {
	t.Helper()
	return r.json(t)["error"].(map[string]any)["code"].(string)
}

type opt func(*http.Request)

func bearer(tok string) opt {
	return func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+tok) }
}
func cookie(c *http.Cookie) opt {
	return func(r *http.Request) {
		if c != nil {
			r.AddCookie(&http.Cookie{Name: c.Name, Value: c.Value})
		}
	}
}

func (a api) do(method, path string, body any, opts ...opt) resp {
	a.t.Helper()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		require.NoError(a.t, err)
		rd = bytes.NewReader(b)
	}
	r := httptest.NewRequest(method, path, rd)
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	return resp{w}
}

func newAPI(t *testing.T, e *env) api {
	t.Helper()
	h := auth.NewHandler(e.svc, auth.CookieConfig{Secure: true})
	tokens, err := pauth.NewTokenIssuer(testSecret, 15*time.Minute)
	require.NoError(t, err)
	authn := pauth.Authenticate(tokens, e.svc)

	router := server.NewRouter(server.Deps{
		Logger:          slog.New(slog.NewTextHandler(io.Discard, nil)),
		FrontendOrigins: []string{"http://localhost:5173"},
		APIRoutes:       []func(chi.Router){func(r chi.Router) { h.Routes(r, authn) }},
	})
	return api{t: t, h: router}
}

func TestAuthHTTP(t *testing.T) {
	e := setup(t)
	a := newAPI(t, e)
	_, users := e.school(t, "http", "school_admin", "teacher")
	admin := users["school_admin"].Email

	t.Run("full session lifecycle", func(t *testing.T) {
		// login
		r := a.do("POST", "/api/v1/auth/login", map[string]string{"email": admin, "password": "Password@1"})
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.json(t)
		access := body["access_token"].(string)
		assert.Equal(t, "Bearer", body["token_type"])
		assert.InDelta(t, 900, body["expires_in"], 2)
		assert.NotContains(t, r.Body.String(), "refresh", "refresh token must never be in the JSON body")

		c := r.refreshCookie()
		require.NotNil(t, c)
		assert.True(t, c.HttpOnly)
		assert.True(t, c.Secure)
		assert.Equal(t, http.SameSiteLaxMode, c.SameSite)
		assert.Equal(t, "/api/v1/auth", c.Path)

		// me
		r = a.do("GET", "/api/v1/me", nil, bearer(access))
		require.Equal(t, 200, r.Code, r.Body.String())
		me := r.json(t)
		assert.Equal(t, admin, me["user"].(map[string]any)["email"])
		assert.Equal(t, "HTTP School", me["school"].(map[string]any)["name"])
		assert.Contains(t, me["roles"], "school_admin")
		assert.Contains(t, me["permissions"], "users:write")
		assert.NotContains(t, r.Body.String(), "password")

		// refresh rotates the cookie
		r = a.do("POST", "/api/v1/auth/refresh", nil, cookie(c))
		require.Equal(t, 200, r.Code, r.Body.String())
		c2 := r.refreshCookie()
		require.NotNil(t, c2)
		assert.NotEqual(t, c.Value, c2.Value)
		assert.NotEmpty(t, r.json(t)["access_token"])

		// replaying the old cookie fails and clears the cookie
		r = a.do("POST", "/api/v1/auth/refresh", nil, cookie(c))
		assert.Equal(t, 401, r.Code)
		assert.Equal(t, "invalid_refresh_token", r.errCode(t))
		assert.Equal(t, -1, r.refreshCookie().MaxAge)

		// logout clears the cookie
		r = a.do("POST", "/api/v1/auth/logout", nil, cookie(c2))
		assert.Equal(t, 204, r.Code)
		assert.Equal(t, -1, r.refreshCookie().MaxAge)
	})

	t.Run("login errors", func(t *testing.T) {
		r := a.do("POST", "/api/v1/auth/login", map[string]string{"email": admin, "password": "nope"})
		assert.Equal(t, 401, r.Code)
		assert.Equal(t, "invalid_credentials", r.errCode(t))

		r = a.do("POST", "/api/v1/auth/login", map[string]string{"email": "not-an-email", "password": ""})
		assert.Equal(t, 422, r.Code)
		details := r.json(t)["error"].(map[string]any)["details"].(map[string]any)
		assert.Contains(t, details, "email")
		assert.Contains(t, details, "password")

		// school_id in the body is rejected outright (tenant comes from the token).
		r = a.do("POST", "/api/v1/auth/login", map[string]any{"email": admin, "password": "Password@1", "school_id": "x"})
		assert.Equal(t, 400, r.Code)
	})

	t.Run("me requires a valid token", func(t *testing.T) {
		assert.Equal(t, 401, a.do("GET", "/api/v1/me", nil).Code)
		assert.Equal(t, 401, a.do("GET", "/api/v1/me", nil, bearer("garbage")).Code)
	})

	t.Run("refresh without cookie", func(t *testing.T) {
		r := a.do("POST", "/api/v1/auth/refresh", nil)
		assert.Equal(t, 401, r.Code)
	})

	t.Run("change password", func(t *testing.T) {
		email := users["teacher"].Email
		r := a.do("POST", "/api/v1/auth/login", map[string]string{"email": email, "password": "Password@1"})
		require.Equal(t, 200, r.Code)
		access, c := r.json(t)["access_token"].(string), r.refreshCookie()

		body := map[string]string{"current_password": "Password@1", "new_password": "short"}
		r = a.do("POST", "/api/v1/auth/change-password", body, bearer(access), cookie(c))
		assert.Equal(t, 422, r.Code)

		body["new_password"] = "Changed@123"
		assert.Equal(t, 401, a.do("POST", "/api/v1/auth/change-password", body).Code, "requires auth")

		r = a.do("POST", "/api/v1/auth/change-password", body, bearer(access), cookie(c))
		assert.Equal(t, 204, r.Code, r.Body.String())

		// The session that changed the password survives.
		assert.Equal(t, 200, a.do("POST", "/api/v1/auth/refresh", nil, cookie(c)).Code)
	})

	t.Run("forgot and reset password", func(t *testing.T) {
		r := a.do("POST", "/api/v1/auth/forgot-password", map[string]string{"email": admin})
		assert.Equal(t, 202, r.Code)
		unknown := a.do("POST", "/api/v1/auth/forgot-password", map[string]string{"email": "ghost@x.test"})
		assert.Equal(t, 202, unknown.Code)
		assert.Equal(t, r.Body.String(), unknown.Body.String(), "response must not reveal whether the email exists")

		token := e.notifier.token(t, admin)
		r = a.do("POST", "/api/v1/auth/reset-password", map[string]string{"token": token, "new_password": "Brand@New1"})
		assert.Equal(t, 204, r.Code, r.Body.String())

		r = a.do("POST", "/api/v1/auth/reset-password", map[string]string{"token": token, "new_password": "Brand@New2"})
		assert.Equal(t, 400, r.Code)
		assert.Equal(t, "invalid_reset_token", r.errCode(t))

		r = a.do("POST", "/api/v1/auth/login", map[string]string{"email": admin, "password": "Brand@New1"})
		assert.Equal(t, 200, r.Code)
	})

	t.Run("disabled user's token stops working immediately", func(t *testing.T) {
		_, u := e.school(t, "httpdis", "teacher")
		r := a.do("POST", "/api/v1/auth/login", map[string]string{"email": u["teacher"].Email, "password": "Password@1"})
		access := r.json(t)["access_token"].(string)
		assert.Equal(t, 200, a.do("GET", "/api/v1/me", nil, bearer(access)).Code)

		_, err := e.pool.Exec(context.Background(), `UPDATE users SET is_active = false WHERE id = $1`, u["teacher"].ID)
		require.NoError(t, err)
		assert.Equal(t, 403, a.do("GET", "/api/v1/me", nil, bearer(access)).Code)
	})
}
