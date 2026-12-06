// Package activity is the read side of the audit log: "who did what, when"
// for the admin dashboard's Recent activities and the activity log page.
// The rows are written by platform/audit inside each module's own
// transactions; this module only reads them.
package activity

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity/activitydb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// PermRead guards the activity log (an existing permission, admins only).
const PermRead = "audit:read"

// Item is one entry of the activity log.
type Item struct {
	ID        uuid.UUID
	Action    string // e.g. "payment.create", "student.admit"
	Entity    string // e.g. "payment", "student"
	EntityID  *uuid.UUID
	ActorID   *uuid.UUID // nil = the system (seed, scheduled jobs)
	ActorName string     // "" when unknown or the system
	Details   map[string]any
	CreatedAt time.Time
}

// Filter narrows the log. Entity "" = every kind of change.
type Filter struct {
	Entity string
}

// Entities that can be filtered on (what the modules audit today).
var Entities = []string{
	"attendance", "event", "exam", "fee_structure", "invoice", "marks", "notice", "payment", "staff", "student", "user",
}

// detailKeys are the before/after fields an item exposes: short labels and
// numbers to build a sentence like "Nasrin collected ৳1,200 (R-2026-0007)".
// Everything else (mark lists, attendance statuses, ids) stays in the log.
var detailKeys = []string{
	"title", "full_name", "student_code", "employee_code", "staff_type", "class_name", "section_name",
	"receipt_no", "invoice_no", "amount_poisha", "discount_poisha", "method", "period", "created", "skipped",
	"date", "email", "reason", "students", "passed", "failed", "status", "category", "start_date", "frequency",
}

// UserNames looks up who the actors are (the auth module implements it).
type UserNames interface {
	UserNames(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error)
}

// Service is the activity module's public API.
type Service interface {
	List(ctx context.Context, f Filter, p httpx.Page) ([]Item, int64, error)
	// Recent returns the newest n items (dashboard).
	Recent(ctx context.Context, n int) ([]Item, error)
}

var _ Service = (*service)(nil)

type service struct {
	q     *activitydb.Queries
	users UserNames
}

// NewService builds the activity service.
func NewService(pool *pgxpool.Pool, users UserNames) Service {
	return &service{q: activitydb.New(pool), users: users}
}

func (s *service) List(ctx context.Context, f Filter, p httpx.Page) ([]Item, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	if f.Entity != "" && !slices.Contains(Entities, f.Entity) {
		return nil, 0, httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
			WithDetails(map[string]any{"entity": "must be one of the logged entities"})
	}
	// &sid: audit_logs.school_id is nullable (platform rows have none).
	rows, err := s.q.ListActivity(ctx, activitydb.ListActivityParams{SchoolID: &sid, Entity: f.Entity, Lim: p.Limit(), Off: p.Offset()})
	if err != nil {
		return nil, 0, fmt.Errorf("list activity: %w", err)
	}
	total, err := s.q.CountActivity(ctx, activitydb.CountActivityParams{SchoolID: &sid, Entity: f.Entity})
	if err != nil {
		return nil, 0, fmt.Errorf("count activity: %w", err)
	}
	items, err := s.describe(ctx, rows)
	return items, total, err
}

func (s *service) Recent(ctx context.Context, n int) ([]Item, error) {
	items, _, err := s.List(ctx, Filter{}, httpx.Page{Page: 1, PageSize: n})
	return items, err
}

// describe maps rows to items, looking up every actor's name in one call.
func (s *service) describe(ctx context.Context, rows []activitydb.ListActivityRow) ([]Item, error) {
	var ids []uuid.UUID
	for _, r := range rows {
		if r.ActorID != nil && !slices.Contains(ids, *r.ActorID) {
			ids = append(ids, *r.ActorID)
		}
	}
	names, err := s.users.UserNames(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]Item, len(rows))
	for i, r := range rows {
		out[i] = Item{
			ID: r.ID, Action: r.Action, Entity: r.Entity, EntityID: r.EntityID, ActorID: r.ActorID,
			Details: details(r.Before, r.After), CreatedAt: r.CreatedAt,
		}
		if r.ActorID != nil {
			out[i].ActorName = names[*r.ActorID]
		}
	}
	return out, nil
}

// details keeps the whitelisted scalar fields of before and after (after
// wins: it is the state the action produced). A pure function.
func details(before, after []byte) map[string]any {
	out := map[string]any{}
	for _, raw := range [][]byte{before, after} {
		if len(raw) == 0 {
			continue
		}
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue // not an object: nothing to show
		}
		for _, k := range detailKeys {
			switch v := m[k].(type) {
			case string, float64, bool:
				out[k] = v
			}
		}
	}
	return out
}
