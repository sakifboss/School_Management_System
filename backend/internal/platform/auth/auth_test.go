package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

const secret = "test-secret-that-is-at-least-32-chars!!"

func newIssuer(t *testing.T) *TokenIssuer {
	t.Helper()
	ti, err := NewTokenIssuer(secret, 15*time.Minute)
	require.NoError(t, err)
	return ti
}

func TestPasswordHasher(t *testing.T) {
	h := NewPasswordHasher(bcrypt.MinCost)
	hash, err := h.Hash("Secret@123")
	require.NoError(t, err)
	assert.NotEqual(t, "Secret@123", hash)
	assert.True(t, h.Verify(hash, "Secret@123"))
	assert.False(t, h.Verify(hash, "secret@123"))
	h.VerifyDummy("anything") // must not panic
}

func TestNewTokenIssuerRejectsShortSecret(t *testing.T) {
	_, err := NewTokenIssuer("short", time.Minute)
	require.Error(t, err)
}

func TestTokenRoundTrip(t *testing.T) {
	ti := newIssuer(t)
	uid, sid := uuid.New(), uuid.New()

	tok, exp, err := ti.Issue(Claims{UserID: uid, SchoolID: &sid})
	require.NoError(t, err)
	assert.WithinDuration(t, time.Now().Add(15*time.Minute), exp, 2*time.Second)

	c, err := ti.Parse(tok)
	require.NoError(t, err)
	assert.Equal(t, uid, c.UserID)
	require.NotNil(t, c.SchoolID)
	assert.Equal(t, sid, *c.SchoolID)

	t.Run("platform user has no school", func(t *testing.T) {
		tok, _, err := ti.Issue(Claims{UserID: uid})
		require.NoError(t, err)
		c, err := ti.Parse(tok)
		require.NoError(t, err)
		assert.Nil(t, c.SchoolID)
	})
}

func TestTokenRejections(t *testing.T) {
	ti := newIssuer(t)
	good, _, err := ti.Issue(Claims{UserID: uuid.New()})
	require.NoError(t, err)

	other, err := NewTokenIssuer(strings.Repeat("x", 40), time.Minute)
	require.NoError(t, err)
	foreign, _, err := other.Issue(Claims{UserID: uuid.New()})
	require.NoError(t, err)

	expiredIssuer := newIssuer(t)
	expiredIssuer.now = func() time.Time { return time.Now().Add(-time.Hour) }
	expired, _, err := expiredIssuer.Issue(Claims{UserID: uuid.New()})
	require.NoError(t, err)

	// An unsigned "alg: none" token must never be accepted.
	none, err := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.RegisteredClaims{
		Subject: uuid.NewString(), Issuer: "school-api", ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	require.NoError(t, err)

	cases := map[string]string{
		"garbage":        "not.a.jwt",
		"wrong secret":   foreign,
		"expired":        expired,
		"alg none":       none,
		"tampered":       good[:len(good)-2] + "xx",
		"empty":          "",
		"only two parts": "a.b",
	}
	for name, tok := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := ti.Parse(tok)
			assert.ErrorIs(t, err, ErrInvalidToken)
		})
	}
}

func TestOpaqueToken(t *testing.T) {
	raw1, hash1, err := NewOpaqueToken()
	require.NoError(t, err)
	raw2, _, err := NewOpaqueToken()
	require.NoError(t, err)

	assert.NotEqual(t, raw1, raw2)
	assert.Len(t, hash1, 32)
	assert.Equal(t, hash1, HashOpaqueToken(raw1))
}

func TestPrincipalHas(t *testing.T) {
	p := &Principal{Roles: []string{"teacher"}, Permissions: []string{"attendance:read", "attendance:write", "school:read"}}
	assert.True(t, p.Has("attendance:write"))
	assert.False(t, p.Has("fees:write"))
	assert.True(t, p.HasRole("teacher"))
	assert.False(t, p.HasRole("school_admin"))
}

// fakeLoader is a hand-written test double for PrincipalLoader.
type fakeLoader struct {
	p   *Principal
	err error
}

func (f fakeLoader) LoadPrincipal(context.Context, uuid.UUID, *uuid.UUID) (*Principal, error) {
	return f.p, f.err
}

func TestAuthenticateAndRequirePermission(t *testing.T) {
	ti := newIssuer(t)
	uid, sid := uuid.New(), uuid.New()
	tok, _, err := ti.Issue(Claims{UserID: uid, SchoolID: &sid})
	require.NoError(t, err)

	principal := &Principal{UserID: uid, SchoolID: &sid, Permissions: []string{"school:read"}}

	// The final handler echoes what the middleware put into the context.
	var gotSchool uuid.UUID
	final := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotSchool, _ = tenant.SchoolID(r.Context())
		w.WriteHeader(http.StatusOK)
	})

	build := func(loader PrincipalLoader, perm string) http.Handler {
		return Authenticate(ti, loader)(RequirePermission(perm)(final))
	}
	call := func(h http.Handler, authHeader string) int {
		r := httptest.NewRequest("GET", "/", nil)
		if authHeader != "" {
			r.Header.Set("Authorization", authHeader)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}

	ok := fakeLoader{p: principal}
	tests := []struct {
		name   string
		h      http.Handler
		header string
		want   int
	}{
		{"no header", build(ok, "school:read"), "", 401},
		{"wrong scheme", build(ok, "school:read"), "Basic " + tok, 401},
		{"bad token", build(ok, "school:read"), "Bearer nope", 401},
		{"loader rejects (disabled user)", build(fakeLoader{err: httpx.ErrUnauthorized}, "school:read"), "Bearer " + tok, 401},
		{"loader db failure", build(fakeLoader{err: errors.New("db down")}, "school:read"), "Bearer " + tok, 500},
		{"missing permission", build(ok, "fees:write"), "Bearer " + tok, 403},
		{"allowed", build(ok, "school:read"), "Bearer " + tok, 200},
		{"lowercase bearer", build(ok, "school:read"), "bearer " + tok, 200},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, call(tc.h, tc.header))
		})
	}
	assert.Equal(t, sid, gotSchool, "tenant must come from the principal")
}

func TestRequirePermissionWithoutAuthenticate(t *testing.T) {
	h := RequirePermission("x:y")(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {}))
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	assert.Equal(t, 401, w.Code)
}
