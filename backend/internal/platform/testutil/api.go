package testutil

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
)

// API drives the real router (all middleware, real Authenticate and
// RequirePermission) for one module's routes. Principals are fake: As()
// mints a token for a user with exactly the permissions you list, so module
// tests don't depend on the auth module.
type API struct {
	t      *testing.T
	h      http.Handler
	tokens *auth.TokenIssuer
	loader *fakeLoader
}

// Mount is how a module registers its routes (same shape as in main.go).
type Mount func(r chi.Router, authn func(http.Handler) http.Handler)

// NewAPI builds a router with the given module routes.
func NewAPI(t *testing.T, mount Mount) *API {
	t.Helper()
	tokens, err := auth.NewTokenIssuer("testutil-secret-at-least-32-characters!", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	loader := &fakeLoader{principals: map[uuid.UUID]*auth.Principal{}}
	authn := auth.Authenticate(tokens, loader)
	h := server.NewRouter(server.Deps{
		Logger:          slog.New(slog.NewTextHandler(io.Discard, nil)),
		FrontendOrigins: []string{"http://localhost:5173"},
		APIRoutes:       []func(chi.Router){func(r chi.Router) { mount(r, authn) }},
	})
	return &API{t: t, h: h, tokens: tokens, loader: loader}
}

// As returns a bearer token for a new user of schoolID holding perms.
func (a *API) As(schoolID uuid.UUID, perms ...string) string {
	a.t.Helper()
	uid := uuid.New()
	sorted := slices.Clone(perms)
	slices.Sort(sorted)
	a.loader.add(&auth.Principal{UserID: uid, SchoolID: &schoolID, Permissions: sorted})
	tok, _, err := a.tokens.Issue(auth.Claims{UserID: uid, SchoolID: &schoolID})
	if err != nil {
		a.t.Fatal(err)
	}
	return tok
}

// AsUser is like As but for a specific user ID (e.g. a real user linked to
// a staff record), so code that looks the user up finds them.
func (a *API) AsUser(schoolID, userID uuid.UUID, perms ...string) string {
	a.t.Helper()
	sorted := slices.Clone(perms)
	slices.Sort(sorted)
	a.loader.add(&auth.Principal{UserID: userID, SchoolID: &schoolID, Permissions: sorted})
	tok, _, err := a.tokens.Issue(auth.Claims{UserID: userID, SchoolID: &schoolID})
	if err != nil {
		a.t.Fatal(err)
	}
	return tok
}

// AsRoles is like AsUser but also gives the user role names, for code that
// targets roles (e.g. notices for teachers only).
func (a *API) AsRoles(schoolID, userID uuid.UUID, roles []string, perms ...string) string {
	a.t.Helper()
	sorted := slices.Clone(perms)
	slices.Sort(sorted)
	a.loader.add(&auth.Principal{UserID: userID, SchoolID: &schoolID, Roles: roles, Permissions: sorted})
	tok, _, err := a.tokens.Issue(auth.Claims{UserID: userID, SchoolID: &schoolID})
	if err != nil {
		a.t.Fatal(err)
	}
	return tok
}

// Response wraps a recorded response with JSON helpers.
type Response struct {
	*httptest.ResponseRecorder
	t *testing.T
}

// JSON decodes the body into a generic map.
func (r Response) JSON() map[string]any {
	r.t.Helper()
	var m map[string]any
	if err := json.Unmarshal(r.Body.Bytes(), &m); err != nil {
		r.t.Fatalf("decode %q: %v", r.Body.String(), err)
	}
	return m
}

// Decode decodes the body into v.
func (r Response) Decode(v any) {
	r.t.Helper()
	if err := json.Unmarshal(r.Body.Bytes(), v); err != nil {
		r.t.Fatalf("decode %q: %v", r.Body.String(), err)
	}
}

// ErrCode returns error.code from an error response.
func (r Response) ErrCode() string {
	r.t.Helper()
	e, _ := r.JSON()["error"].(map[string]any)
	c, _ := e["code"].(string)
	return c
}

// ErrDetails returns error.details from an error response.
func (r Response) ErrDetails() map[string]any {
	r.t.Helper()
	e, _ := r.JSON()["error"].(map[string]any)
	d, _ := e["details"].(map[string]any)
	return d
}

// Do sends a request. body may be nil, a string (sent raw) or any value
// (sent as JSON). token may be "" for anonymous calls.
func (a *API) Do(method, path, token string, body any) Response {
	a.t.Helper()
	var rd io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		rd = bytes.NewBufferString(b)
	default:
		raw, err := json.Marshal(b)
		if err != nil {
			a.t.Fatal(err)
		}
		rd = bytes.NewReader(raw)
	}
	req := httptest.NewRequestWithContext(context.Background(), method, path, rd)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, req)
	return Response{ResponseRecorder: w, t: a.t}
}

// DoRaw sends a request with an explicit content type and body, e.g. a
// multipart/form-data upload built with Multipart.
func (a *API) DoRaw(method, path, token, contentType string, body io.Reader) Response {
	a.t.Helper()
	req := httptest.NewRequestWithContext(context.Background(), method, path, body)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, req)
	return Response{ResponseRecorder: w, t: a.t}
}

// Multipart builds a multipart/form-data body with text fields and at most
// one file. It returns the body and its Content-Type (with boundary).
func Multipart(t *testing.T, fields map[string]string, fileField, fileName string, file []byte) (io.Reader, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for k, v := range fields {
		if err := mw.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	if fileField != "" {
		fw, err := mw.CreateFormFile(fileField, fileName)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := fw.Write(file); err != nil {
			t.Fatal(err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	return &buf, mw.FormDataContentType()
}

type fakeLoader struct {
	mu         sync.Mutex
	principals map[uuid.UUID]*auth.Principal
}

func (f *fakeLoader) add(p *auth.Principal) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.principals[p.UserID] = p
}

func (f *fakeLoader) LoadPrincipal(_ context.Context, userID uuid.UUID, _ *uuid.UUID) (*auth.Principal, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	p, ok := f.principals[userID]
	if !ok {
		return nil, httpx.ErrUnauthorized
	}
	return p, nil
}
