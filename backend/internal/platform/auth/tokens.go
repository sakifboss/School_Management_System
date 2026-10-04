package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// Claims are the fields inside an access token.
type Claims struct {
	UserID   uuid.UUID
	SchoolID *uuid.UUID // nil for platform users
}

type jwtClaims struct {
	SchoolID string `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

// ErrInvalidToken covers malformed, expired and wrongly signed tokens.
var ErrInvalidToken = errors.New("invalid access token")

// TokenIssuer signs and verifies short-lived JWT access tokens (HS256).
type TokenIssuer struct {
	secret []byte
	ttl    time.Duration
	issuer string
	now    func() time.Time
}

// NewTokenIssuer builds an issuer. secret must be at least 32 bytes.
func NewTokenIssuer(secret string, ttl time.Duration) (*TokenIssuer, error) {
	if len(secret) < 32 {
		return nil, errors.New("JWT secret must be at least 32 characters")
	}
	return &TokenIssuer{secret: []byte(secret), ttl: ttl, issuer: "school-api", now: time.Now}, nil
}

// TTL is how long issued access tokens stay valid.
func (t *TokenIssuer) TTL() time.Duration { return t.ttl }

// Issue creates a signed access token and returns it with its expiry.
func (t *TokenIssuer) Issue(c Claims) (string, time.Time, error) {
	now := t.now()
	exp := now.Add(t.ttl)
	jc := jwtClaims{
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   c.UserID.String(),
			Issuer:    t.issuer,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(exp),
		},
	}
	if c.SchoolID != nil {
		jc.SchoolID = c.SchoolID.String()
	}
	s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jc).SignedString(t.secret)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("sign access token: %w", err)
	}
	return s, exp, nil
}

// Parse verifies the signature, issuer and expiry and returns the claims.
func (t *TokenIssuer) Parse(token string) (Claims, error) {
	var jc jwtClaims
	_, err := jwt.ParseWithClaims(token, &jc,
		func(*jwt.Token) (any, error) { return t.secret, nil },
		// Pinning the algorithm blocks "alg: none" and algorithm-swap attacks.
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithIssuer(t.issuer),
		jwt.WithExpirationRequired(),
		jwt.WithTimeFunc(t.now),
	)
	if err != nil {
		return Claims{}, ErrInvalidToken
	}

	uid, err := uuid.Parse(jc.Subject)
	if err != nil {
		return Claims{}, ErrInvalidToken
	}
	c := Claims{UserID: uid}
	if jc.SchoolID != "" {
		sid, err := uuid.Parse(jc.SchoolID)
		if err != nil {
			return Claims{}, ErrInvalidToken
		}
		c.SchoolID = &sid
	}
	return c, nil
}

// NewOpaqueToken returns a random URL-safe token (for refresh and password
// reset) and its SHA-256 hash. Only the hash is stored in the database, so a
// database leak does not leak usable tokens.
func NewOpaqueToken() (raw string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("generate token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, HashOpaqueToken(raw), nil
}

// HashOpaqueToken hashes a raw opaque token for lookup.
func HashOpaqueToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}
