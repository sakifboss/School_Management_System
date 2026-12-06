// Package audit writes rows to audit_logs (CLAUDE.md rule 7).
//
// Call Record with the SAME transaction that performs the change, so the
// change and its audit row are committed (or rolled back) together:
//
//	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
//	    ... update marks ...
//	    return audit.Record(ctx, tx, audit.Entry{
//	        Action: "update", Entity: "marks", EntityID: &id, Before: old, After: updated,
//	    })
//	})
package audit

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Execer is satisfied by *pgxpool.Pool, *pgx.Conn and pgx.Tx. Accepting this
// small interface lets callers pass their transaction.
type Execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// Entry describes one audited change.
type Entry struct {
	Action   string     // "create", "update", "delete", "password.change", ...
	Entity   string     // table or domain name: "marks", "invoice", "user"
	EntityID *uuid.UUID // the changed row
	Before   any        // state before the change (nil for create); never secrets
	After    any        // state after the change (nil for delete); never secrets

	// Optional overrides. By default the actor and school come from the
	// authenticated principal in ctx. Set these for flows without a logged-in
	// user, such as password reset.
	ActorID  *uuid.UUID
	SchoolID *uuid.UUID
}

const insertSQL = `
INSERT INTO audit_logs (id, school_id, actor_id, action, entity, entity_id, before, after, ip, request_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`

// Record inserts one audit row using db (pass the current transaction).
func Record(ctx context.Context, db Execer, e Entry) error {
	if e.Action == "" || e.Entity == "" {
		return fmt.Errorf("audit: action and entity are required")
	}

	// Precedence: explicit override > tenant in ctx > the principal's school.
	actor, school := e.ActorID, e.SchoolID
	p := auth.FromContext(ctx)
	// uuid.Nil is the "system" principal (seed, jobs): no actor.
	if actor == nil && p != nil && p.UserID != uuid.Nil {
		actor = &p.UserID
	}
	if school == nil {
		if sid, err := tenant.SchoolID(ctx); err == nil {
			school = &sid
		} else if p != nil {
			school = p.SchoolID
		}
	}

	before, err := toJSON(e.Before)
	if err != nil {
		return fmt.Errorf("audit: marshal before: %w", err)
	}
	after, err := toJSON(e.After)
	if err != nil {
		return fmt.Errorf("audit: marshal after: %w", err)
	}

	id, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("audit: new id: %w", err)
	}
	meta := httpx.MetaFrom(ctx)
	if _, err := db.Exec(ctx, insertSQL, id, school, actor, e.Action, e.Entity, e.EntityID,
		before, after, meta.IP, meta.RequestID); err != nil {
		return fmt.Errorf("audit: insert: %w", err)
	}
	return nil
}

// toJSON returns nil (SQL NULL) for nil values so "no state" is not stored
// as the JSON literal null.
func toJSON(v any) ([]byte, error) {
	if v == nil {
		return nil, nil
	}
	return json.Marshal(v)
}
