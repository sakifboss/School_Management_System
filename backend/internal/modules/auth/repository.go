package auth

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/auth/authdb"
)

// repository wraps the sqlc-generated queries and adds transactions.
type repository struct {
	pool *pgxpool.Pool
	q    *authdb.Queries
}

func newRepository(pool *pgxpool.Pool) *repository {
	return &repository{pool: pool, q: authdb.New(pool)}
}

// inTx runs fn inside one transaction (CLAUDE.md rule 10). If fn returns an
// error everything is rolled back; otherwise it is committed.
// fn receives both the typed queries and the raw tx (for audit.Record).
func (r *repository) inTx(ctx context.Context, fn func(q *authdb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

// isNotFound reports whether a query returned no rows.
func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// isUniqueViolation reports a duplicate key error (SQLSTATE 23505).
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}
