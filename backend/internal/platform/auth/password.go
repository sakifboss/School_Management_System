// Package auth holds authentication primitives shared by all modules:
// password hashing, JWT access tokens, opaque refresh/reset tokens, the
// request Principal and the Authenticate / RequirePermission middleware.
//
// It does not touch the database. Loading users and permissions is done by
// the auth module, which implements the PrincipalLoader interface.
package auth

import (
	"fmt"

	"golang.org/x/crypto/bcrypt"
)

// DefaultBcryptCost is ~250ms per hash on a modern CPU: slow for attackers,
// fine for a login.
const DefaultBcryptCost = 12

// PasswordHasher hashes and verifies passwords with bcrypt.
// The cost is configurable so tests can use bcrypt.MinCost and stay fast.
type PasswordHasher struct {
	cost int
	// dummy is a valid hash used to spend the same time on unknown emails,
	// so response timing doesn't reveal which emails exist.
	dummy []byte
}

// NewPasswordHasher builds a hasher with the given bcrypt cost.
func NewPasswordHasher(cost int) *PasswordHasher {
	dummy, err := bcrypt.GenerateFromPassword([]byte("timing-equalizer"), cost)
	if err != nil {
		panic(fmt.Sprintf("bcrypt setup: %v", err)) // only fails for an invalid cost
	}
	return &PasswordHasher{cost: cost, dummy: dummy}
}

// Hash returns the bcrypt hash of password.
func (h *PasswordHasher) Hash(password string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(password), h.cost)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return string(b), nil
}

// Verify reports whether password matches hash.
func (h *PasswordHasher) Verify(hash, password string) bool {
	err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password))
	return err == nil
}

// VerifyDummy burns the same CPU time as Verify for a non-existent user.
func (h *PasswordHasher) VerifyDummy(password string) {
	_ = bcrypt.CompareHashAndPassword(h.dummy, []byte(password))
}
