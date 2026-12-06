package students

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
)

type repository struct {
	pool *pgxpool.Pool
	q    *studentsdb.Queries
}

func newRepository(pool *pgxpool.Pool) *repository {
	return &repository{pool: pool, q: studentsdb.New(pool)}
}

// inTx runs fn in one transaction; any error rolls everything back.
func (r *repository) inTx(ctx context.Context, fn func(q *studentsdb.Queries) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx))
	})
}

// inTxAudit is inTx that also hands fn the transaction, for audit.Record
// (the change and its audit row must commit together, CLAUDE.md rule 7).
func (r *repository) inTxAudit(ctx context.Context, fn func(q *studentsdb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// pgConstraint returns the violated constraint for unique/check/FK errors.
func pgConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.ConstraintName
	}
	return ""
}

// wrap adds context to err; it returns nil for a nil err so it can wrap the
// result of a call directly: `return wrap("op", q.Do(ctx))`.
func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
