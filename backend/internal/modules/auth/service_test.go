package auth_test

import (
	"context"
	"io"
	"log/slog"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

const testSecret = "test-secret-that-is-at-least-32-chars!!"

// captureNotifier records reset links instead of sending them.
type captureNotifier struct {
	mu    sync.Mutex
	links map[string]string // email -> link
}

func (c *captureNotifier) SendPasswordReset(_ context.Context, email, _, link string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.links[email] = link
	return nil
}

func (c *captureNotifier) token(t *testing.T, email string) string {
	t.Helper()
	c.mu.Lock()
	defer c.mu.Unlock()
	link, ok := c.links[email]
	require.True(t, ok, "no reset link sent to %s", email)
	u, err := url.Parse(link)
	require.NoError(t, err)
	return u.Query().Get("token")
}

// clock is a controllable time source for expiry tests.
type clock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *clock) Now() time.Time                { c.mu.Lock(); defer c.mu.Unlock(); return c.now }
func (c *clock) Add(d time.Duration)           { c.mu.Lock(); defer c.mu.Unlock(); c.now = c.now.Add(d) }
func newClock() *clock                         { return &clock{now: time.Now()} }
func ctxAs(p *pauth.Principal) context.Context { return pauth.WithPrincipal(context.Background(), p) }

type env struct {
	svc      auth.Service
	pool     *pgxpool.Pool
	notifier *captureNotifier
	clock    *clock
}

func setup(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	issuer, err := pauth.NewTokenIssuer(testSecret, 15*time.Minute)
	require.NoError(t, err)
	n := &captureNotifier{links: map[string]string{}}
	c := newClock()
	svc := auth.NewService(auth.Deps{
		Pool:     pool,
		Hasher:   pauth.NewPasswordHasher(bcrypt.MinCost), // fast hashing in tests
		Tokens:   issuer,
		Notifier: n,
		Config:   auth.Config{RefreshTTL: 24 * time.Hour, ResetTTL: 30 * time.Minute, ResetURL: "http://localhost:5173/reset-password"},
		Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
		Now:      c.Now,
	})
	return &env{svc: svc, pool: pool, notifier: n, clock: c}
}

// school creates a school with one user per given role; each user's email is
// "<role>@<code>.test" and password "Password@1".
func (e *env) school(t *testing.T, code string, roles ...string) (auth.School, map[string]auth.User) {
	t.Helper()
	ctx := context.Background()
	sc, err := e.svc.CreateSchool(ctx, auth.CreateSchoolInput{Name: strings.ToUpper(code) + " School", Code: code})
	require.NoError(t, err)
	users := map[string]auth.User{}
	for _, r := range roles {
		u, err := e.svc.CreateUser(ctx, auth.CreateUserInput{
			SchoolID: &sc.ID, Email: r + "@" + code + ".test", Password: "Password@1", FullName: r + " " + code, Roles: []string{r},
		})
		require.NoError(t, err)
		users[r] = u
	}
	return sc, users
}

func (e *env) login(t *testing.T, email string) auth.Session {
	t.Helper()
	s, err := e.svc.Login(context.Background(), auth.LoginInput{Email: email, Password: "Password@1"})
	require.NoError(t, err)
	return s
}

func code(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

// One container for the whole package keeps the suite fast; each subtest
// uses its own school so they never see each other's data.
func TestAuthService(t *testing.T) {
	e := setup(t)
	ctx := context.Background()

	t.Run("login", func(t *testing.T) {
		_, users := e.school(t, "login", "school_admin")
		email := users["school_admin"].Email

		s := e.login(t, email)
		assert.NotEmpty(t, s.AccessToken)
		assert.NotEmpty(t, s.RefreshToken)
		assert.Equal(t, users["school_admin"].ID, s.UserID)

		_, err := e.svc.Login(ctx, auth.LoginInput{Email: email, Password: "wrong"})
		assert.Equal(t, "invalid_credentials", code(t, err))

		_, err = e.svc.Login(ctx, auth.LoginInput{Email: "nobody@x.test", Password: "Password@1"})
		assert.Equal(t, "invalid_credentials", code(t, err), "unknown email must look identical to wrong password")

		// Emails are case-insensitive (citext).
		_, err = e.svc.Login(ctx, auth.LoginInput{Email: strings.ToUpper(email), Password: "Password@1"})
		assert.NoError(t, err)
	})

	t.Run("disabled user and disabled school cannot log in", func(t *testing.T) {
		sc, users := e.school(t, "disabled", "teacher", "accountant")
		_, err := e.pool.Exec(ctx, `UPDATE users SET is_active = false WHERE id = $1`, users["teacher"].ID)
		require.NoError(t, err)
		_, err = e.svc.Login(ctx, auth.LoginInput{Email: users["teacher"].Email, Password: "Password@1"})
		assert.Equal(t, "account_disabled", code(t, err))

		_, err = e.pool.Exec(ctx, `UPDATE schools SET is_active = false WHERE id = $1`, sc.ID)
		require.NoError(t, err)
		_, err = e.svc.Login(ctx, auth.LoginInput{Email: users["accountant"].Email, Password: "Password@1"})
		assert.Equal(t, "account_disabled", code(t, err))
	})

	t.Run("refresh rotates the token", func(t *testing.T) {
		_, users := e.school(t, "rotate", "teacher")
		s1 := e.login(t, users["teacher"].Email)

		s2, err := e.svc.Refresh(ctx, s1.RefreshToken)
		require.NoError(t, err)
		assert.NotEqual(t, s1.RefreshToken, s2.RefreshToken)
		assert.NotEmpty(t, s2.AccessToken)

		s3, err := e.svc.Refresh(ctx, s2.RefreshToken)
		require.NoError(t, err)
		assert.NotEqual(t, s2.RefreshToken, s3.RefreshToken)
	})

	t.Run("reusing a rotated refresh token revokes the whole family", func(t *testing.T) {
		_, users := e.school(t, "reuse", "teacher")
		s1 := e.login(t, users["teacher"].Email)
		s2, err := e.svc.Refresh(ctx, s1.RefreshToken)
		require.NoError(t, err)

		// Attacker replays the old token.
		_, err = e.svc.Refresh(ctx, s1.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		// The legitimate newest token is now dead too.
		_, err = e.svc.Refresh(ctx, s2.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		// Other devices (other families) are unaffected.
		other := e.login(t, users["teacher"].Email)
		_, err = e.svc.Refresh(ctx, other.RefreshToken)
		assert.NoError(t, err)
	})

	t.Run("concurrent refresh with the same token: exactly one wins", func(t *testing.T) {
		_, users := e.school(t, "race", "teacher")
		s := e.login(t, users["teacher"].Email)

		var wg sync.WaitGroup
		results := make(chan error, 5)
		for range 5 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, err := e.svc.Refresh(ctx, s.RefreshToken)
				results <- err
			}()
		}
		wg.Wait()
		close(results)
		ok := 0
		for err := range results {
			if err == nil {
				ok++
			}
		}
		assert.Equal(t, 1, ok)
	})

	t.Run("expired and unknown refresh tokens fail", func(t *testing.T) {
		_, users := e.school(t, "expire", "teacher")
		s := e.login(t, users["teacher"].Email)

		_, err := e.svc.Refresh(ctx, "made-up-token")
		assert.Equal(t, "invalid_refresh_token", code(t, err))
		_, err = e.svc.Refresh(ctx, "")
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		e.clock.Add(25 * time.Hour)
		defer e.clock.Add(-25 * time.Hour)
		_, err = e.svc.Refresh(ctx, s.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))
	})

	t.Run("logout revokes the session and is idempotent", func(t *testing.T) {
		_, users := e.school(t, "logout", "teacher")
		s := e.login(t, users["teacher"].Email)

		require.NoError(t, e.svc.Logout(ctx, s.RefreshToken))
		_, err := e.svc.Refresh(ctx, s.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		require.NoError(t, e.svc.Logout(ctx, s.RefreshToken))
		require.NoError(t, e.svc.Logout(ctx, ""))
	})

	t.Run("me and principal reflect roles and permissions", func(t *testing.T) {
		sc, users := e.school(t, "perms", "school_admin", "teacher")

		admin, err := e.svc.LoadPrincipal(ctx, users["school_admin"].ID, &sc.ID)
		require.NoError(t, err)
		assert.Equal(t, []string{"school_admin"}, admin.Roles)
		assert.True(t, admin.Has("users:write"))
		assert.True(t, admin.Has("audit:read"))

		teacher, err := e.svc.LoadPrincipal(ctx, users["teacher"].ID, &sc.ID)
		require.NoError(t, err)
		assert.True(t, teacher.Has("school:read"))
		assert.False(t, teacher.Has("users:write"))

		me, err := e.svc.Me(ctxAs(teacher))
		require.NoError(t, err)
		assert.Equal(t, users["teacher"].Email, me.User.Email)
		require.NotNil(t, me.School)
		assert.Equal(t, sc.ID, me.School.ID)
		// Later phases grant teachers more permissions, so check membership
		// rather than the exact list.
		assert.Equal(t, teacher.Permissions, me.Permissions)
		assert.Contains(t, me.Permissions, "school:read")
		assert.NotContains(t, me.Permissions, "users:write")
	})

	t.Run("tenant isolation: school A user cannot act in school B", func(t *testing.T) {
		scA, usersA := e.school(t, "tenanta", "school_admin")
		scB, usersB := e.school(t, "tenantb", "school_admin")

		// A token claiming school B for a school A user is rejected.
		_, err := e.svc.LoadPrincipal(ctx, usersA["school_admin"].ID, &scB.ID)
		assert.Equal(t, httpx.CodeUnauthorized, code(t, err))

		// A token with no school (platform-level) for a school user is rejected.
		_, err = e.svc.LoadPrincipal(ctx, usersA["school_admin"].ID, nil)
		assert.Equal(t, httpx.CodeUnauthorized, code(t, err))

		// Me only ever returns the caller's own school.
		pA, err := e.svc.LoadPrincipal(ctx, usersA["school_admin"].ID, &scA.ID)
		require.NoError(t, err)
		me, err := e.svc.Me(ctxAs(pA))
		require.NoError(t, err)
		assert.Equal(t, scA.ID, me.School.ID)

		// Forged principal: school A's admin pretending to be in school B
		// cannot read B's user.
		forged := &pauth.Principal{UserID: usersB["school_admin"].ID, SchoolID: &scA.ID}
		_, err = e.svc.Me(ctxAs(forged))
		assert.Equal(t, httpx.CodeUnauthorized, code(t, err))
	})

	t.Run("disabling a user takes effect on the next request", func(t *testing.T) {
		sc, users := e.school(t, "revoke", "teacher")
		_, err := e.svc.LoadPrincipal(ctx, users["teacher"].ID, &sc.ID)
		require.NoError(t, err)

		_, err = e.pool.Exec(ctx, `UPDATE users SET is_active = false WHERE id = $1`, users["teacher"].ID)
		require.NoError(t, err)
		_, err = e.svc.LoadPrincipal(ctx, users["teacher"].ID, &sc.ID)
		assert.Equal(t, "account_disabled", code(t, err))
	})

	t.Run("change password", func(t *testing.T) {
		sc, users := e.school(t, "chpw", "teacher")
		u := users["teacher"]
		current := e.login(t, u.Email)
		otherDevice := e.login(t, u.Email)
		p, err := e.svc.LoadPrincipal(ctx, u.ID, &sc.ID)
		require.NoError(t, err)
		as := ctxAs(p)

		err = e.svc.ChangePassword(as, "wrong", "NewPass@123", current.RefreshToken)
		assert.Equal(t, httpx.CodeValidation, code(t, err))
		assert.Contains(t, httpx.AsAppError(err).Details, "current_password")

		err = e.svc.ChangePassword(as, "Password@1", "Password@1", current.RefreshToken)
		assert.Contains(t, httpx.AsAppError(err).Details, "new_password")

		require.NoError(t, e.svc.ChangePassword(as, "Password@1", "NewPass@123", current.RefreshToken))

		_, err = e.svc.Login(ctx, auth.LoginInput{Email: u.Email, Password: "Password@1"})
		assert.Equal(t, "invalid_credentials", code(t, err))
		_, err = e.svc.Login(ctx, auth.LoginInput{Email: u.Email, Password: "NewPass@123"})
		assert.NoError(t, err)

		// This device stays logged in; the other one is signed out.
		_, err = e.svc.Refresh(ctx, current.RefreshToken)
		assert.NoError(t, err)
		_, err = e.svc.Refresh(ctx, otherDevice.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		var n int
		require.NoError(t, e.pool.QueryRow(ctx,
			`SELECT count(*) FROM audit_logs WHERE action = 'password.change' AND entity_id = $1 AND actor_id = $1 AND school_id = $2`,
			u.ID, sc.ID).Scan(&n))
		assert.Equal(t, 1, n)
	})

	t.Run("forgot and reset password", func(t *testing.T) {
		_, users := e.school(t, "reset", "teacher")
		u := users["teacher"]
		session := e.login(t, u.Email)

		require.NoError(t, e.svc.ForgotPassword(ctx, u.Email))
		first := e.notifier.token(t, u.Email)
		require.NoError(t, e.svc.ForgotPassword(ctx, u.Email))
		token := e.notifier.token(t, u.Email)
		assert.NotEqual(t, first, token)

		// Only the newest link works.
		err := e.svc.ResetPassword(ctx, first, "Reset@1234")
		assert.Equal(t, "invalid_reset_token", code(t, err))

		require.NoError(t, e.svc.ResetPassword(ctx, token, "Reset@1234"))
		_, err = e.svc.Login(ctx, auth.LoginInput{Email: u.Email, Password: "Reset@1234"})
		assert.NoError(t, err)

		// Single use.
		err = e.svc.ResetPassword(ctx, token, "Again@1234")
		assert.Equal(t, "invalid_reset_token", code(t, err))

		// All existing sessions were revoked.
		_, err = e.svc.Refresh(ctx, session.RefreshToken)
		assert.Equal(t, "invalid_refresh_token", code(t, err))

		var n int
		require.NoError(t, e.pool.QueryRow(ctx,
			`SELECT count(*) FROM audit_logs WHERE action = 'password.reset' AND entity_id = $1`, u.ID).Scan(&n))
		assert.Equal(t, 1, n)
	})

	t.Run("reset token expires", func(t *testing.T) {
		_, users := e.school(t, "resetexp", "teacher")
		require.NoError(t, e.svc.ForgotPassword(ctx, users["teacher"].Email))
		token := e.notifier.token(t, users["teacher"].Email)

		e.clock.Add(31 * time.Minute)
		defer e.clock.Add(-31 * time.Minute)
		err := e.svc.ResetPassword(ctx, token, "Reset@1234")
		assert.Equal(t, "invalid_reset_token", code(t, err))
	})

	t.Run("forgot password for unknown email is silent", func(t *testing.T) {
		require.NoError(t, e.svc.ForgotPassword(ctx, "ghost@nowhere.test"))
		e.notifier.mu.Lock()
		_, sent := e.notifier.links["ghost@nowhere.test"]
		e.notifier.mu.Unlock()
		assert.False(t, sent)
	})

	t.Run("create user validations", func(t *testing.T) {
		sc, users := e.school(t, "create", "teacher")

		_, err := e.svc.CreateUser(ctx, auth.CreateUserInput{
			SchoolID: &sc.ID, Email: users["teacher"].Email, Password: "Password@1", FullName: "Dup", Roles: []string{"teacher"},
		})
		assert.Equal(t, "email_taken", code(t, err))

		_, err = e.svc.CreateUser(ctx, auth.CreateUserInput{
			SchoolID: &sc.ID, Email: "x@create.test", Password: "Password@1", FullName: "X", Roles: []string{"wizard"},
		})
		assert.Equal(t, httpx.CodeValidation, code(t, err))

		_, err = e.svc.CreateUser(ctx, auth.CreateUserInput{
			SchoolID: &sc.ID, Email: "y@create.test", Password: "Password@1", FullName: "Y", Roles: []string{"super_admin"},
		})
		assert.Equal(t, httpx.CodeValidation, code(t, err))

		// Failed creates roll back completely: the user row must not exist.
		var n int
		require.NoError(t, e.pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE email IN ('x@create.test','y@create.test')`).Scan(&n))
		assert.Zero(t, n)

		_, err = e.svc.CreateSchool(ctx, auth.CreateSchoolInput{Name: "Again", Code: "CREATE"})
		assert.Equal(t, "school_code_taken", code(t, err), "school codes are case-insensitive")
	})

	t.Run("user names stay inside the school", func(t *testing.T) {
		sc, users := e.school(t, "names", "school_admin", "teacher")
		_, others := e.school(t, "names2", "teacher")
		ids := []uuid.UUID{users["school_admin"].ID, users["teacher"].ID, others["teacher"].ID, uuid.New()}
		got, err := e.svc.UserNames(testutil.SchoolCtx(sc.ID), ids)
		require.NoError(t, err)
		assert.Equal(t, map[uuid.UUID]string{
			users["school_admin"].ID: "school_admin names",
			users["teacher"].ID:      "teacher names",
		}, got, "another school's user and unknown ids are left out")

		got, err = e.svc.UserNames(testutil.SchoolCtx(sc.ID), nil)
		require.NoError(t, err)
		assert.Empty(t, got)
	})

	t.Run("platform user (super_admin) has no school", func(t *testing.T) {
		u, err := e.svc.CreateUser(ctx, auth.CreateUserInput{
			Email: "root@platform.test", Password: "Password@1", FullName: "Root", Roles: []string{"super_admin"},
		})
		require.NoError(t, err)
		p, err := e.svc.LoadPrincipal(ctx, u.ID, nil)
		require.NoError(t, err)
		me, err := e.svc.Me(ctxAs(p))
		require.NoError(t, err)
		assert.Nil(t, me.School)
	})
}
