package academics

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics/academicsdb"
)

type repository struct {
	pool *pgxpool.Pool
	q    *academicsdb.Queries
}

func newRepository(pool *pgxpool.Pool) *repository {
	return &repository{pool: pool, q: academicsdb.New(pool)}
}

// inTx runs fn in one transaction; any error rolls everything back.
func (r *repository) inTx(ctx context.Context, fn func(q *academicsdb.Queries) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx))
	})
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// pgConstraint returns the violated constraint name for unique (23505) and
// check (23514) violations, or "" for any other error.
func pgConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && (pgErr.Code == "23505" || pgErr.Code == "23514") {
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
