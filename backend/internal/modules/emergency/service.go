package emergency

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency/emergencydb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the emergency module's public API.
type Service interface {
	// List is the country-wide numbers and the school's own, in the order
	// the office set.
	List(ctx context.Context) (List, error)
	CreateContact(ctx context.Context, in Input) (Contact, error)
	UpdateContact(ctx context.Context, id uuid.UUID, in Input) (Contact, error)
	DeleteContact(ctx context.Context, id uuid.UUID) error
	// Reorder sets the order of the school's contacts. ids must name every
	// contact of the school exactly once.
	Reorder(ctx context.Context, ids []uuid.UUID) ([]Contact, error)
}

// List is what every panel shows.
type List struct {
	National []NationalContact
	School   []Contact
}

var _ Service = (*service)(nil)

var (
	ErrContactNotFound = httpx.NewError(http.StatusNotFound, "contact_not_found", "emergency contact not found")
	ErrTooMany         = httpx.NewError(http.StatusConflict, "too_many_contacts", fmt.Sprintf("a school can have at most %d emergency contacts", MaxContacts))
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type service struct {
	pool *pgxpool.Pool
	q    *emergencydb.Queries
}

// NewService builds the emergency contacts service.
func NewService(pool *pgxpool.Pool) Service {
	return &service{pool: pool, q: emergencydb.New(pool)}
}

func (s *service) List(ctx context.Context) (List, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return List{}, err
	}
	rows, err := s.q.ListContacts(ctx, sid)
	if err != nil {
		return List{}, fmt.Errorf("list emergency contacts: %w", err)
	}
	return List{National: National, School: toContacts(rows)}, nil
}

func (s *service) CreateContact(ctx context.Context, in Input) (Contact, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Contact{}, err
	}
	if d := normalize(&in); len(d) > 0 {
		return Contact{}, errInvalid(d)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Contact{}, err
	}
	var row emergencydb.EmergencyContact
	// The count check, the insert and the audit row run in one transaction.
	// The school's lock makes two simultaneous adds take turns, so the
	// limit can't be passed by racing.
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := lockSchool(ctx, tx, sid); err != nil {
			return err
		}
		n, err := q.CountContacts(ctx, sid)
		if err != nil {
			return err
		}
		if n >= MaxContacts {
			return ErrTooMany
		}
		next, err := q.NextSortOrder(ctx, sid)
		if err != nil {
			return err
		}
		row, err = q.CreateContact(ctx, emergencydb.CreateContactParams{
			ID: id, SchoolID: sid, Name: in.Name, NameBn: in.NameBn, Phone: in.Phone, Category: in.Category,
			Notes: in.Notes, SortOrder: next,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "emergency_contact.create", Entity: "emergency_contact", EntityID: &id, After: auditView(row)})
	})
	if errors.Is(err, ErrTooMany) {
		return Contact{}, ErrTooMany
	}
	if err != nil {
		return Contact{}, fmt.Errorf("create emergency contact: %w", err)
	}
	return toContact(row), nil
}

func (s *service) UpdateContact(ctx context.Context, id uuid.UUID, in Input) (Contact, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Contact{}, err
	}
	if d := normalize(&in); len(d) > 0 {
		return Contact{}, errInvalid(d)
	}
	var row emergencydb.EmergencyContact
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		old, err := q.GetContact(ctx, emergencydb.GetContactParams{ID: id, SchoolID: sid})
		if err != nil {
			return err
		}
		row, err = q.UpdateContact(ctx, emergencydb.UpdateContactParams{
			ID: id, SchoolID: sid, Name: in.Name, NameBn: in.NameBn, Phone: in.Phone, Category: in.Category, Notes: in.Notes,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "emergency_contact.update", Entity: "emergency_contact", EntityID: &id,
			Before: auditView(old), After: auditView(row)})
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Contact{}, ErrContactNotFound
	}
	if err != nil {
		return Contact{}, fmt.Errorf("update emergency contact: %w", err)
	}
	return toContact(row), nil
}

func (s *service) DeleteContact(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		old, err := q.GetContact(ctx, emergencydb.GetContactParams{ID: id, SchoolID: sid})
		if err != nil {
			return err
		}
		if err := q.SoftDeleteContact(ctx, emergencydb.SoftDeleteContactParams{ID: id, SchoolID: sid}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "emergency_contact.delete", Entity: "emergency_contact", EntityID: &id, Before: auditView(old)})
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrContactNotFound
	}
	if err != nil {
		return fmt.Errorf("delete emergency contact: %w", err)
	}
	return nil
}

func (s *service) Reorder(ctx context.Context, ids []uuid.UUID) ([]Contact, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	var out []Contact
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if err := lockSchool(ctx, tx, sid); err != nil {
			return err
		}
		rows, err := q.ListContacts(ctx, sid)
		if err != nil {
			return err
		}
		if d := checkOrder(rows, ids); len(d) > 0 {
			return errInvalid(d)
		}
		for i, id := range ids {
			if err := q.SetSortOrder(ctx, emergencydb.SetSortOrderParams{ID: id, SchoolID: sid, SortOrder: int32(i)}); err != nil { //nolint:gosec // i < MaxContacts
				return err
			}
		}
		if rows, err = q.ListContacts(ctx, sid); err != nil {
			return err
		}
		out = toContacts(rows)
		return audit.Record(ctx, tx, audit.Entry{Action: "emergency_contact.reorder", Entity: "emergency_contact",
			After: map[string]any{"ids": ids}})
	})
	if httpx.AsAppError(err).Status == http.StatusUnprocessableEntity {
		return nil, err
	}
	if err != nil {
		return nil, fmt.Errorf("reorder emergency contacts: %w", err)
	}
	return out, nil
}

// lockSchool takes a transaction-scoped advisory lock for the school's
// contact list (released at commit or rollback). An advisory lock, not a
// row lock on schools: this module doesn't touch other modules' tables.
func lockSchool(ctx context.Context, tx pgx.Tx, sid uuid.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('emergency_contacts:' || $1::text, 0))`, sid)
	return err
}

// checkOrder: ids must be exactly the school's contacts, each once.
func checkOrder(rows []emergencydb.EmergencyContact, ids []uuid.UUID) map[string]any {
	have := make(map[uuid.UUID]bool, len(rows))
	for _, r := range rows {
		have[r.ID] = true
	}
	seen := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		if !have[id] || seen[id] {
			return map[string]any{"ids": "must list each of the school's contacts exactly once"}
		}
		seen[id] = true
	}
	if len(ids) != len(rows) {
		return map[string]any{"ids": "must list each of the school's contacts exactly once"}
	}
	return nil
}

func toContact(r emergencydb.EmergencyContact) Contact {
	return Contact{
		ID: r.ID, Name: r.Name, NameBn: r.NameBn, Phone: r.Phone, Category: r.Category, Notes: r.Notes,
		SortOrder: int(r.SortOrder), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toContacts(rows []emergencydb.EmergencyContact) []Contact {
	out := make([]Contact, len(rows))
	for i, r := range rows {
		out[i] = toContact(r)
	}
	return out
}

// auditView is what the audit log keeps of a contact ("name" is shown in
// the activity log).
func auditView(r emergencydb.EmergencyContact) map[string]any {
	return map[string]any{"name": r.Name, "phone": r.Phone, "category": r.Category}
}
