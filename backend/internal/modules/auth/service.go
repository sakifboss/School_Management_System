package auth

import (
	"context"
	"fmt"
	"log/slog"
	"net/url"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/auth/authdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the auth module's public API. Other modules and the HTTP
// handler depend on this interface, not on the concrete struct, so tests can
// substitute fakes and the implementation can change freely.
type Service interface {
	Login(ctx context.Context, in LoginInput) (Session, error)
	Refresh(ctx context.Context, refreshToken string) (Session, error)
	Logout(ctx context.Context, refreshToken string) error
	Me(ctx context.Context) (Me, error)
	ForgotPassword(ctx context.Context, email string) error
	ResetPassword(ctx context.Context, token, newPassword string) error
	ChangePassword(ctx context.Context, currentPassword, newPassword, currentRefreshToken string) error

	CreateSchool(ctx context.Context, in CreateSchoolInput) (School, error)
	GetSchoolByCode(ctx context.Context, code string) (School, error)
	CreateUser(ctx context.Context, in CreateUserInput) (User, error)
	// FindUserByEmail finds a user of the caller's school (seed, staff linking).
	FindUserByEmail(ctx context.Context, email string) (User, error)
	// CurrentSchool returns the caller's school (marksheets, letterheads).
	CurrentSchool(ctx context.Context) (School, error)
	// UserNames returns the full names of users of the caller's school, by
	// id (the activity log shows who did what). Unknown ids are left out.
	UserNames(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error)

	// LoadPrincipal implements platform/auth.PrincipalLoader.
	LoadPrincipal(ctx context.Context, userID uuid.UUID, schoolID *uuid.UUID) (*pauth.Principal, error)
}

// Compile-time checks: the build fails if service stops satisfying either
// interface. `var _ I = (*T)(nil)` costs nothing at runtime.
var (
	_ Service               = (*service)(nil)
	_ pauth.PrincipalLoader = (*service)(nil)
)

type service struct {
	repo     *repository
	hasher   *pauth.PasswordHasher
	tokens   *pauth.TokenIssuer
	notifier ResetNotifier
	cfg      Config
	log      *slog.Logger
	now      func() time.Time // injectable clock for expiry tests
}

// Deps groups the service's collaborators.
type Deps struct {
	Pool     *pgxpool.Pool
	Hasher   *pauth.PasswordHasher
	Tokens   *pauth.TokenIssuer
	Notifier ResetNotifier
	Config   Config
	Logger   *slog.Logger
	Now      func() time.Time // optional; defaults to time.Now
}

// NewService builds the auth service.
func NewService(d Deps) Service {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	return &service{
		repo:     newRepository(d.Pool),
		hasher:   d.Hasher,
		tokens:   d.Tokens,
		notifier: d.Notifier,
		cfg:      d.Config,
		log:      d.Logger,
		now:      now,
	}
}

// ---------------------------------------------------------------- login

func (s *service) Login(ctx context.Context, in LoginInput) (Session, error) {
	u, err := s.repo.q.GetUserByEmailForLogin(ctx, in.Email)
	if isNotFound(err) {
		// Spend the same time as a real check so attackers can't discover
		// which emails exist by measuring response time.
		s.hasher.VerifyDummy(in.Password)
		return Session{}, ErrInvalidCredentials
	}
	if err != nil {
		return Session{}, wrap("login: get user", err)
	}
	if !s.hasher.Verify(u.PasswordHash, in.Password) {
		return Session{}, ErrInvalidCredentials
	}
	if err := s.ensureActive(ctx, s.repo.q, u); err != nil {
		return Session{}, err
	}

	var sess Session
	err = s.repo.inTx(ctx, func(q *authdb.Queries, _ pgx.Tx) error {
		familyID, err := uuid.NewV7()
		if err != nil {
			return err
		}
		sess, _, err = s.newSession(ctx, q, u, familyID)
		if err != nil {
			return err
		}
		return q.TouchUserLastLogin(ctx, u.ID)
	})
	if err != nil {
		return Session{}, wrap("login", err)
	}
	return sess, nil
}

// ensureActive rejects disabled users and users of disabled schools.
func (s *service) ensureActive(ctx context.Context, q *authdb.Queries, u authdb.User) error {
	if !u.IsActive {
		return ErrAccountDisabled
	}
	if u.SchoolID != nil {
		sc, err := q.GetSchool(ctx, *u.SchoolID)
		if isNotFound(err) {
			return ErrAccountDisabled
		}
		if err != nil {
			return wrap("get school", err)
		}
		if !sc.IsActive {
			return ErrAccountDisabled
		}
	}
	return nil
}

// newSession stores a new refresh token in familyID and signs an access
// token. It also returns the new refresh token's row ID (used for rotation).
func (s *service) newSession(ctx context.Context, q *authdb.Queries, u authdb.User, familyID uuid.UUID) (Session, uuid.UUID, error) {
	raw, hash, err := pauth.NewOpaqueToken()
	if err != nil {
		return Session{}, uuid.Nil, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Session{}, uuid.Nil, err
	}
	meta := httpx.MetaFrom(ctx)
	rt, err := q.CreateRefreshToken(ctx, authdb.CreateRefreshTokenParams{
		ID:        id,
		UserID:    u.ID,
		SchoolID:  u.SchoolID,
		TokenHash: hash,
		FamilyID:  familyID,
		ExpiresAt: s.now().Add(s.cfg.RefreshTTL),
		UserAgent: meta.UserAgent,
		Ip:        meta.IP,
	})
	if err != nil {
		return Session{}, uuid.Nil, wrap("create refresh token", err)
	}

	access, exp, err := s.tokens.Issue(pauth.Claims{UserID: u.ID, SchoolID: u.SchoolID})
	if err != nil {
		return Session{}, uuid.Nil, err
	}
	return Session{
		AccessToken:      access,
		AccessExpiresAt:  exp,
		RefreshToken:     raw,
		RefreshExpiresAt: rt.ExpiresAt,
		UserID:           u.ID,
	}, rt.ID, nil
}

// -------------------------------------------------------------- refresh

func (s *service) Refresh(ctx context.Context, raw string) (Session, error) {
	if raw == "" {
		return Session{}, ErrInvalidRefresh
	}
	var (
		sess    Session
		revoked bool
	)
	err := s.repo.inTx(ctx, func(q *authdb.Queries, _ pgx.Tx) error {
		rt, err := q.GetRefreshTokenForUpdate(ctx, pauth.HashOpaqueToken(raw))
		if isNotFound(err) {
			return ErrInvalidRefresh
		}
		if err != nil {
			return wrap("get refresh token", err)
		}

		// A token that was already rotated is being used again: either the
		// user's cookie was stolen or a client bug. Kill the whole family.
		if rt.RevokedAt != nil {
			if err := q.RevokeRefreshTokenFamily(ctx, rt.FamilyID); err != nil {
				return wrap("revoke family", err)
			}
			revoked = true
			return nil // commit the revocation
		}
		if !s.now().Before(rt.ExpiresAt) {
			return ErrInvalidRefresh
		}

		u, err := q.GetUserInSchool(ctx, authdb.GetUserInSchoolParams{ID: rt.UserID, SchoolID: rt.SchoolID})
		if isNotFound(err) {
			return ErrInvalidRefresh
		}
		if err != nil {
			return wrap("get user", err)
		}
		if err := s.ensureActive(ctx, q, u); err != nil {
			return err
		}

		var newID uuid.UUID
		sess, newID, err = s.newSession(ctx, q, u, rt.FamilyID)
		if err != nil {
			return err
		}
		return q.RotateRefreshToken(ctx, authdb.RotateRefreshTokenParams{ID: rt.ID, ReplacedBy: &newID})
	})
	if err != nil {
		return Session{}, err
	}
	if revoked {
		s.log.WarnContext(ctx, "refresh token reuse detected; session family revoked")
		return Session{}, ErrInvalidRefresh
	}
	return sess, nil
}

// --------------------------------------------------------------- logout

func (s *service) Logout(ctx context.Context, raw string) error {
	if raw == "" {
		return nil // already logged out; logout is idempotent
	}
	return s.repo.inTx(ctx, func(q *authdb.Queries, _ pgx.Tx) error {
		rt, err := q.GetRefreshTokenForUpdate(ctx, pauth.HashOpaqueToken(raw))
		if isNotFound(err) {
			return nil
		}
		if err != nil {
			return wrap("logout: get token", err)
		}
		return wrap("logout: revoke", q.RevokeRefreshTokenFamily(ctx, rt.FamilyID))
	})
}

// ------------------------------------------------------------------- me

func (s *service) Me(ctx context.Context) (Me, error) {
	p := pauth.FromContext(ctx)
	if p == nil {
		return Me{}, httpx.ErrUnauthorized
	}
	u, err := s.repo.q.GetUserInSchool(ctx, authdb.GetUserInSchoolParams{ID: p.UserID, SchoolID: p.SchoolID})
	if isNotFound(err) {
		return Me{}, httpx.ErrUnauthorized
	}
	if err != nil {
		return Me{}, wrap("me: get user", err)
	}
	me := Me{User: toUser(u), Roles: p.Roles, Permissions: p.Permissions}
	if u.SchoolID != nil {
		sc, err := s.repo.q.GetSchool(ctx, *u.SchoolID)
		if err != nil {
			return Me{}, wrap("me: get school", err)
		}
		school := toSchool(sc)
		me.School = &school
	}
	return me, nil
}

// LoadPrincipal is called by the Authenticate middleware on every request.
func (s *service) LoadPrincipal(ctx context.Context, userID uuid.UUID, schoolID *uuid.UUID) (*pauth.Principal, error) {
	// Scoping by schoolID means a token can only ever act inside the school
	// it was issued for, even if the user row were moved.
	u, err := s.repo.q.GetUserInSchool(ctx, authdb.GetUserInSchoolParams{ID: userID, SchoolID: schoolID})
	if isNotFound(err) {
		return nil, httpx.ErrUnauthorized
	}
	if err != nil {
		return nil, wrap("load principal: user", err)
	}
	if err := s.ensureActive(ctx, s.repo.q, u); err != nil {
		return nil, err
	}
	roles, err := s.repo.q.ListUserRoleNames(ctx, authdb.ListUserRoleNamesParams{UserID: u.ID, SchoolID: u.SchoolID})
	if err != nil {
		return nil, wrap("load principal: roles", err)
	}
	perms, err := s.repo.q.ListUserPermissionCodes(ctx, authdb.ListUserPermissionCodesParams{UserID: u.ID, SchoolID: u.SchoolID})
	if err != nil {
		return nil, wrap("load principal: permissions", err)
	}
	// perms come back sorted (ORDER BY), which Principal.Has relies on.
	return &pauth.Principal{UserID: u.ID, SchoolID: u.SchoolID, Roles: roles, Permissions: perms}, nil
}

// ------------------------------------------------------------ passwords

func (s *service) ForgotPassword(ctx context.Context, email string) error {
	u, err := s.repo.q.GetUserByEmailForLogin(ctx, email)
	if isNotFound(err) {
		return nil // never reveal whether an email is registered
	}
	if err != nil {
		return wrap("forgot password: get user", err)
	}
	if s.ensureActive(ctx, s.repo.q, u) != nil {
		return nil
	}

	raw, hash, err := pauth.NewOpaqueToken()
	if err != nil {
		return err
	}
	err = s.repo.inTx(ctx, func(q *authdb.Queries, _ pgx.Tx) error {
		// Only the newest link works.
		if err := q.InvalidateUserPasswordResetTokens(ctx, u.ID); err != nil {
			return err
		}
		id, err := uuid.NewV7()
		if err != nil {
			return err
		}
		return q.CreatePasswordResetToken(ctx, authdb.CreatePasswordResetTokenParams{
			ID: id, UserID: u.ID, SchoolID: u.SchoolID, TokenHash: hash, ExpiresAt: s.now().Add(s.cfg.ResetTTL),
		})
	})
	if err != nil {
		return wrap("forgot password", err)
	}

	link := s.cfg.ResetURL + "?token=" + url.QueryEscape(raw)
	if err := s.notifier.SendPasswordReset(ctx, u.Email, u.FullName, link); err != nil {
		// Log but don't fail: the response must look the same either way.
		s.log.ErrorContext(ctx, "send password reset", "err", err, "user_id", u.ID)
	}
	return nil
}

func (s *service) ResetPassword(ctx context.Context, raw, newPassword string) error {
	newHash, err := s.hasher.Hash(newPassword)
	if err != nil {
		return err
	}
	return s.repo.inTx(ctx, func(q *authdb.Queries, tx pgx.Tx) error {
		t, err := q.GetPasswordResetTokenForUpdate(ctx, pauth.HashOpaqueToken(raw))
		if isNotFound(err) {
			return ErrInvalidResetToken
		}
		if err != nil {
			return wrap("reset: get token", err)
		}
		if t.UsedAt != nil || !s.now().Before(t.ExpiresAt) {
			return ErrInvalidResetToken
		}
		u, err := q.GetUserInSchool(ctx, authdb.GetUserInSchoolParams{ID: t.UserID, SchoolID: t.SchoolID})
		if isNotFound(err) || (err == nil && !u.IsActive) {
			return ErrInvalidResetToken
		}
		if err != nil {
			return wrap("reset: get user", err)
		}

		if err := q.UpdateUserPassword(ctx, authdb.UpdateUserPasswordParams{PasswordHash: newHash, ID: u.ID, SchoolID: u.SchoolID}); err != nil {
			return wrap("reset: update password", err)
		}
		if err := q.InvalidateUserPasswordResetTokens(ctx, u.ID); err != nil {
			return wrap("reset: invalidate tokens", err)
		}
		// Log out every device: whoever had the old password loses access.
		if err := q.RevokeUserRefreshTokensExceptFamily(ctx, authdb.RevokeUserRefreshTokensExceptFamilyParams{UserID: u.ID, KeepFamilyID: uuid.Nil}); err != nil {
			return wrap("reset: revoke sessions", err)
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "password.reset", Entity: "user", EntityID: &u.ID, ActorID: &u.ID, SchoolID: u.SchoolID,
		})
	})
}

func (s *service) ChangePassword(ctx context.Context, current, next, currentRefresh string) error {
	p := pauth.FromContext(ctx)
	if p == nil {
		return httpx.ErrUnauthorized
	}
	u, err := s.repo.q.GetUserInSchool(ctx, authdb.GetUserInSchoolParams{ID: p.UserID, SchoolID: p.SchoolID})
	if isNotFound(err) {
		return httpx.ErrUnauthorized
	}
	if err != nil {
		return wrap("change password: get user", err)
	}
	if !s.hasher.Verify(u.PasswordHash, current) {
		return ErrWrongPassword
	}
	if current == next {
		return ErrSamePassword
	}
	newHash, err := s.hasher.Hash(next)
	if err != nil {
		return err
	}

	return s.repo.inTx(ctx, func(q *authdb.Queries, tx pgx.Tx) error {
		if err := q.UpdateUserPassword(ctx, authdb.UpdateUserPasswordParams{PasswordHash: newHash, ID: u.ID, SchoolID: u.SchoolID}); err != nil {
			return wrap("change password: update", err)
		}

		// Keep the session that made this request; sign out all others.
		keep := uuid.Nil
		if currentRefresh != "" {
			rt, err := q.GetRefreshTokenForUpdate(ctx, pauth.HashOpaqueToken(currentRefresh))
			if err == nil && rt.UserID == u.ID && rt.RevokedAt == nil {
				keep = rt.FamilyID
			} else if err != nil && !isNotFound(err) {
				return wrap("change password: current session", err)
			}
		}
		if err := q.RevokeUserRefreshTokensExceptFamily(ctx, authdb.RevokeUserRefreshTokensExceptFamilyParams{UserID: u.ID, KeepFamilyID: keep}); err != nil {
			return wrap("change password: revoke sessions", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "password.change", Entity: "user", EntityID: &u.ID})
	})
}

// ------------------------------------------------------ schools & users

func (s *service) CreateSchool(ctx context.Context, in CreateSchoolInput) (School, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return School{}, err
	}
	sc, err := s.repo.q.CreateSchool(ctx, authdb.CreateSchoolParams{
		ID: id, Name: in.Name, Code: in.Code, Address: in.Address, Phone: in.Phone, Email: in.Email,
	})
	if isUniqueViolation(err) {
		return School{}, httpx.NewError(409, "school_code_taken", "a school with this code already exists")
	}
	if err != nil {
		return School{}, wrap("create school", err)
	}
	return toSchool(sc), nil
}

func (s *service) GetSchoolByCode(ctx context.Context, code string) (School, error) {
	sc, err := s.repo.q.GetSchoolByCode(ctx, code)
	if isNotFound(err) {
		return School{}, httpx.ErrNotFound
	}
	if err != nil {
		return School{}, wrap("get school by code", err)
	}
	return toSchool(sc), nil
}

// CreateUser creates a user and assigns system roles in one transaction.
func (s *service) CreateUser(ctx context.Context, in CreateUserInput) (User, error) {
	hash, err := s.hasher.Hash(in.Password)
	if err != nil {
		return User{}, err
	}
	locale := in.Locale
	if locale == "" {
		locale = "bn"
	}
	id, err := uuid.NewV7()
	if err != nil {
		return User{}, err
	}

	var created authdb.User
	err = s.repo.inTx(ctx, func(q *authdb.Queries, tx pgx.Tx) error {
		created, err = q.CreateUser(ctx, authdb.CreateUserParams{
			ID: id, SchoolID: in.SchoolID, Email: in.Email, PasswordHash: hash,
			FullName: in.FullName, Phone: in.Phone, Locale: locale,
		})
		if isUniqueViolation(err) {
			return ErrEmailTaken
		}
		if err != nil {
			return wrap("create user", err)
		}
		for _, name := range in.Roles {
			role, err := q.GetSystemRoleByName(ctx, name)
			if isNotFound(err) {
				return httpx.NewError(422, httpx.CodeValidation, "some fields are invalid").
					WithDetails(map[string]any{"roles": fmt.Sprintf("unknown role %q", name)})
			}
			if err != nil {
				return wrap("get role", err)
			}
			if name == "super_admin" && in.SchoolID != nil {
				return httpx.NewError(422, httpx.CodeValidation, "super_admin cannot belong to a school")
			}
			if err := q.AssignRole(ctx, authdb.AssignRoleParams{UserID: created.ID, RoleID: role.ID, SchoolID: in.SchoolID}); err != nil {
				return wrap("assign role", err)
			}
		}
		// Role assignment is audited (rule 7). Never put the password hash here.
		return audit.Record(ctx, tx, audit.Entry{
			Action: "create", Entity: "user", EntityID: &created.ID, SchoolID: in.SchoolID,
			After: map[string]any{"email": created.Email, "roles": in.Roles},
		})
	})
	if err != nil {
		return User{}, err
	}
	return toUser(created), nil
}

func (s *service) CurrentSchool(ctx context.Context) (School, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return School{}, err
	}
	sc, err := s.repo.q.GetSchool(ctx, sid)
	if err != nil {
		return School{}, wrap("get school", err)
	}
	return toSchool(sc), nil
}

func (s *service) UserNames(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.repo.q.ListUserNames(ctx, authdb.ListUserNamesParams{Ids: ids, SchoolID: &sid})
	if err != nil {
		return nil, wrap("list user names", err)
	}
	for _, r := range rows {
		out[r.ID] = r.FullName
	}
	return out, nil
}

func (s *service) FindUserByEmail(ctx context.Context, email string) (User, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return User{}, err
	}
	u, err := s.repo.q.GetUserByEmailForLogin(ctx, email)
	// A user of another school is reported as not found.
	if isNotFound(err) || (err == nil && (u.SchoolID == nil || *u.SchoolID != sid)) {
		return User{}, httpx.ErrNotFound
	}
	if err != nil {
		return User{}, wrap("find user by email", err)
	}
	return toUser(u), nil
}

// -------------------------------------------------------------- mapping

func toUser(u authdb.User) User {
	return User{
		ID: u.ID, SchoolID: u.SchoolID, Email: u.Email, FullName: u.FullName, Phone: u.Phone,
		Locale: u.Locale, IsActive: u.IsActive, LastLoginAt: u.LastLoginAt, CreatedAt: u.CreatedAt,
	}
}

func toSchool(s authdb.School) School {
	return School{ID: s.ID, Name: s.Name, Code: s.Code, Address: s.Address, Phone: s.Phone, Email: s.Email, Timezone: s.Timezone}
}
