package auth

import (
	"time"

	"github.com/google/uuid"
)

// Request and response bodies. JSON names are the API contract documented in
// api/openapi.yaml; keep both in sync.

type loginRequest struct {
	Email    string `json:"email" validate:"required,email,max=254"`
	Password string `json:"password" validate:"required,max=72"`
}

type forgotPasswordRequest struct {
	Email string `json:"email" validate:"required,email,max=254"`
}

type resetPasswordRequest struct {
	Token       string `json:"token" validate:"required,max=128"`
	NewPassword string `json:"new_password" validate:"required,min=8,max=72"`
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password" validate:"required,max=72"`
	NewPassword     string `json:"new_password" validate:"required,min=8,max=72"`
}

type tokenResponse struct {
	AccessToken string    `json:"access_token"`
	TokenType   string    `json:"token_type"`
	ExpiresIn   int       `json:"expires_in"` // seconds
	ExpiresAt   time.Time `json:"expires_at"`
}

type messageResponse struct {
	Message string `json:"message"`
}

type userDTO struct {
	ID          uuid.UUID  `json:"id"`
	Email       string     `json:"email"`
	FullName    string     `json:"full_name"`
	Phone       string     `json:"phone"`
	Locale      string     `json:"locale"`
	LastLoginAt *time.Time `json:"last_login_at"`
}

type schoolDTO struct {
	ID       uuid.UUID `json:"id"`
	Name     string    `json:"name"`
	Code     string    `json:"code"`
	Address  string    `json:"address"`
	Phone    string    `json:"phone"`
	Email    *string   `json:"email"`
	Timezone string    `json:"timezone"`
}

type meResponse struct {
	User        userDTO    `json:"user"`
	School      *schoolDTO `json:"school"`
	Roles       []string   `json:"roles"`
	Permissions []string   `json:"permissions"`
}

func toTokenResponse(s Session, now time.Time) tokenResponse {
	return tokenResponse{
		AccessToken: s.AccessToken,
		TokenType:   "Bearer",
		ExpiresIn:   int(s.AccessExpiresAt.Sub(now).Round(time.Second).Seconds()),
		ExpiresAt:   s.AccessExpiresAt,
	}
}

func toMeResponse(m Me) meResponse {
	resp := meResponse{
		User: userDTO{
			ID: m.User.ID, Email: m.User.Email, FullName: m.User.FullName,
			Phone: m.User.Phone, Locale: m.User.Locale, LastLoginAt: m.User.LastLoginAt,
		},
		Roles:       nonNil(m.Roles),
		Permissions: nonNil(m.Permissions),
	}
	if m.School != nil {
		resp.School = &schoolDTO{
			ID: m.School.ID, Name: m.School.Name, Code: m.School.Code, Address: m.School.Address,
			Phone: m.School.Phone, Email: m.School.Email, Timezone: m.School.Timezone,
		}
	}
	return resp
}

// nonNil makes sure JSON gets [] instead of null.
func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
