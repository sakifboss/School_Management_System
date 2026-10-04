// Package auth is the module that owns schools, users, roles, permissions,
// sessions and password resets. Other modules use it only through the
// exported Service interface.
package auth

import (
	"time"

	"github.com/google/uuid"
)

// Session is the result of a login or refresh. The refresh token is returned
// to the handler, which puts it in an httpOnly cookie; it never appears in a
// JSON body.
type Session struct {
	AccessToken      string
	AccessExpiresAt  time.Time
	RefreshToken     string
	RefreshExpiresAt time.Time
	UserID           uuid.UUID
}

// School is the public view of a school.
type School struct {
	ID       uuid.UUID
	Name     string
	Code     string
	Address  string
	Phone    string
	Email    *string
	Timezone string
}

// User is the public view of a user (no password hash).
type User struct {
	ID          uuid.UUID
	SchoolID    *uuid.UUID
	Email       string
	FullName    string
	Phone       string
	Locale      string
	IsActive    bool
	LastLoginAt *time.Time
	CreatedAt   time.Time
}

// Me is everything the frontend needs after login (GET /me).
type Me struct {
	User        User
	School      *School // nil for platform users
	Roles       []string
	Permissions []string
}

// LoginInput is a login attempt.
type LoginInput struct {
	Email     string
	Password  string
	UserAgent string
	IP        string
}

// CreateSchoolInput creates a school (used by seed; super admin APIs in Phase 18).
type CreateSchoolInput struct {
	Name    string
	Code    string
	Address string
	Phone   string
	Email   *string
}

// CreateUserInput creates a user with system roles.
type CreateUserInput struct {
	SchoolID *uuid.UUID
	Email    string
	Password string
	FullName string
	Phone    string
	Locale   string
	Roles    []string // system role names, e.g. "teacher"
}

// Config controls token lifetimes and the reset link.
type Config struct {
	RefreshTTL time.Duration
	ResetTTL   time.Duration
	// ResetURL is the frontend page that accepts ?token=...
	ResetURL string
}
