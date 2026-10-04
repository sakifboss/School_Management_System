package auth

import (
	"context"
	"log/slog"
)

// ResetNotifier delivers password-reset links. Phase 11 adds real email/SMS
// delivery through platform/notify; until then the console notifier is used.
type ResetNotifier interface {
	SendPasswordReset(ctx context.Context, email, fullName, link string) error
}

// ConsoleNotifier logs reset links instead of sending them (dev only).
type ConsoleNotifier struct{ Log *slog.Logger }

func (n ConsoleNotifier) SendPasswordReset(ctx context.Context, email, fullName, link string) error {
	n.Log.InfoContext(ctx, "password reset link (console notifier)", "email", email, "name", fullName, "link", link)
	return nil
}
