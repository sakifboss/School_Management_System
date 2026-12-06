package events

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/events/eventsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the events module's public API.
type Service interface {
	CreateEvent(ctx context.Context, in Input) (Event, error)
	UpdateEvent(ctx context.Context, id uuid.UUID, in Input) (Event, error)
	DeleteEvent(ctx context.Context, id uuid.UUID) error
	// GetEvent returns an event the caller may see (managers: any).
	GetEvent(ctx context.Context, id uuid.UUID) (Event, error)
	// ListEvents returns the caller's events overlapping f.From..f.To.
	ListEvents(ctx context.Context, f ListFilter) ([]Event, error)
	// Upcoming returns the caller's next events from today on (running ones
	// included), at most limit. Used by the dashboards.
	Upcoming(ctx context.Context, limit int) ([]Event, error)
}

var _ Service = (*service)(nil)

var ErrEventNotFound = httpx.NewError(http.StatusNotFound, "event_not_found", "event not found")

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type service struct {
	pool *pgxpool.Pool
	q    *eventsdb.Queries
	now  func() time.Time
}

// Deps groups the service's collaborators. Now is the clock (tests pin it).
type Deps struct {
	Pool *pgxpool.Pool
	Now  func() time.Time
}

// NewService builds the events service.
func NewService(d Deps) Service {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	return &service{pool: d.Pool, q: eventsdb.New(d.Pool), now: now}
}

// dhaka is the school's time zone: "today" is the Dhaka calendar day.
var dhaka = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Dhaka")
	if err != nil {
		return time.FixedZone("BDT", 6*3600) // no tzdata: Dhaka has no DST
	}
	return loc
}()

func (s *service) today() time.Time {
	y, m, d := s.now().In(dhaka).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func (s *service) CreateEvent(ctx context.Context, in Input) (Event, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Event{}, err
	}
	if d := normalize(&in); len(d) > 0 {
		return Event{}, errInvalid(d)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Event{}, err
	}
	var creator *uuid.UUID
	if p := auth.FromContext(ctx); p != nil && p.UserID != uuid.Nil { // uuid.Nil = system (seed)
		creator = &p.UserID
	}
	var row eventsdb.Event
	// The event and its audit row (Recent activities) commit together.
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		row, err = s.q.WithTx(tx).CreateEvent(ctx, eventsdb.CreateEventParams{
			ID: id, SchoolID: sid, Title: in.Title, Description: in.Description, Category: in.Category,
			StartDate: in.StartDate, EndDate: in.EndDate, StartMinute: minutes(in.StartMinute), EndMinute: minutes(in.EndMinute),
			Location: in.Location, AudienceRoles: in.AudienceRoles, CreatedBy: creator,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "event.create", Entity: "event", EntityID: &id, After: auditView(row)})
	})
	if err != nil {
		return Event{}, fmt.Errorf("create event: %w", err)
	}
	return toEvent(row), nil
}

func (s *service) UpdateEvent(ctx context.Context, id uuid.UUID, in Input) (Event, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Event{}, err
	}
	if d := normalize(&in); len(d) > 0 {
		return Event{}, errInvalid(d)
	}
	var row eventsdb.Event
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		old, err := q.GetEvent(ctx, eventsdb.GetEventParams{ID: id, SchoolID: sid})
		if err != nil {
			return err
		}
		row, err = q.UpdateEvent(ctx, eventsdb.UpdateEventParams{
			ID: id, SchoolID: sid, Title: in.Title, Description: in.Description, Category: in.Category,
			StartDate: in.StartDate, EndDate: in.EndDate, StartMinute: minutes(in.StartMinute), EndMinute: minutes(in.EndMinute),
			Location: in.Location, AudienceRoles: in.AudienceRoles,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "event.update", Entity: "event", EntityID: &id, Before: auditView(old), After: auditView(row)})
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, ErrEventNotFound
	}
	if err != nil {
		return Event{}, fmt.Errorf("update event: %w", err)
	}
	return toEvent(row), nil
}

func (s *service) DeleteEvent(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		old, err := q.GetEvent(ctx, eventsdb.GetEventParams{ID: id, SchoolID: sid})
		if err != nil {
			return err
		}
		if err := q.SoftDeleteEvent(ctx, eventsdb.SoftDeleteEventParams{ID: id, SchoolID: sid}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "event.delete", Entity: "event", EntityID: &id, Before: auditView(old)})
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrEventNotFound
	}
	if err != nil {
		return fmt.Errorf("delete event: %w", err)
	}
	return nil
}

func (s *service) GetEvent(ctx context.Context, id uuid.UUID) (Event, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Event{}, err
	}
	row, err := s.q.GetEvent(ctx, eventsdb.GetEventParams{ID: id, SchoolID: sid})
	if errors.Is(err, pgx.ErrNoRows) {
		return Event{}, ErrEventNotFound
	}
	if err != nil {
		return Event{}, fmt.Errorf("get event: %w", err)
	}
	all, roles := viewer(ctx)
	if !all && !visibleTo(row.AudienceRoles, roles) {
		return Event{}, ErrEventNotFound // 404, not 403: don't reveal events meant for others
	}
	return toEvent(row), nil
}

func (s *service) ListEvents(ctx context.Context, f ListFilter) ([]Event, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	d := map[string]any{}
	switch {
	case f.From.IsZero():
		d["from"] = "is required (YYYY-MM-DD)"
	case f.To.IsZero():
		d["to"] = "is required (YYYY-MM-DD)"
	case f.To.Before(f.From):
		d["to"] = "must be on or after from"
	case f.To.Sub(f.From) > MaxRangeDays*24*time.Hour:
		d["to"] = fmt.Sprintf("the range can be at most %d days", MaxRangeDays)
	}
	if f.Category != "" && !slices.Contains(Categories, f.Category) {
		d["category"] = "must be one of the event categories"
	}
	if len(d) > 0 {
		return nil, errInvalid(d)
	}
	all, roles := viewer(ctx)
	rows, err := s.q.ListEvents(ctx, eventsdb.ListEventsParams{
		SchoolID: sid, FromDate: f.From, ToDate: f.To, Category: f.Category, AllRoles: all, Roles: roles, Lim: MaxListed,
	})
	if err != nil {
		return nil, fmt.Errorf("list events: %w", err)
	}
	return toEvents(rows), nil
}

func (s *service) Upcoming(ctx context.Context, limit int) ([]Event, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	if limit < 1 || limit > 50 {
		limit = 5
	}
	all, roles := viewer(ctx)
	rows, err := s.q.UpcomingEvents(ctx, eventsdb.UpcomingEventsParams{
		SchoolID: sid, FromDate: s.today(), AllRoles: all, Roles: roles, Lim: int32(limit), //nolint:gosec // limit is 1..50
	})
	if err != nil {
		return nil, fmt.Errorf("upcoming events: %w", err)
	}
	return toEvents(rows), nil
}

// ---------------------------------------------------------------- helpers

// viewer returns whether the caller manages events (sees all of them) and
// their roles for the audience check.
func viewer(ctx context.Context) (all bool, roles []string) {
	roles = []string{}
	p := auth.FromContext(ctx)
	if p == nil {
		return false, roles
	}
	return p.Has(PermWrite), append(roles, p.Roles...)
}

// visibleTo is the Go mirror of the SQL audience rule, for one event.
func visibleTo(audience, roles []string) bool {
	if len(audience) == 0 {
		return true
	}
	return slices.ContainsFunc(roles, func(r string) bool { return slices.Contains(audience, r) })
}

// minutes converts an optional int to the int16 column type.
func minutes(m *int) *int16 {
	if m == nil {
		return nil
	}
	v := int16(*m) //nolint:gosec // validated to 0..1440
	return &v
}

func toEvent(r eventsdb.Event) Event {
	e := Event{
		ID: r.ID, Title: r.Title, Description: r.Description, Category: r.Category, StartDate: r.StartDate, EndDate: r.EndDate,
		Location: r.Location, AudienceRoles: r.AudienceRoles, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
	if r.StartMinute != nil && r.EndMinute != nil {
		sm, em := int(*r.StartMinute), int(*r.EndMinute)
		e.StartMinute, e.EndMinute = &sm, &em
	}
	if e.AudienceRoles == nil {
		e.AudienceRoles = []string{}
	}
	return e
}

func toEvents(rows []eventsdb.Event) []Event {
	out := make([]Event, len(rows))
	for i, r := range rows {
		out[i] = toEvent(r)
	}
	return out
}

// auditView is what the audit log keeps of an event: enough for the
// Recent activities feed ("title") without copying the whole row.
func auditView(r eventsdb.Event) map[string]any {
	return map[string]any{
		"title": r.Title, "category": r.Category,
		"start_date": r.StartDate.Format(time.DateOnly), "end_date": r.EndDate.Format(time.DateOnly),
	}
}
