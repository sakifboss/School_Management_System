package staff

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff/staffdb"
)

type repository struct {
	pool *pgxpool.Pool
	q    *staffdb.Queries
}

func newRepository(pool *pgxpool.Pool) *repository {
	return &repository{pool: pool, q: staffdb.New(pool)}
}

func (r *repository) inTx(ctx context.Context, fn func(q *staffdb.Queries) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx))
	})
}

// inTxAudit is inTx that also hands fn the transaction, for audit.Record
// (the change and its audit row must commit together, CLAUDE.md rule 7).
func (r *repository) inTxAudit(ctx context.Context, fn func(q *staffdb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func pgConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.ConstraintName
	}
	return ""
}

// wrap adds context to err; it returns nil for a nil err.
func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
