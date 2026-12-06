package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MaxDBFileBytes caps one file in the database store. Upload handlers set
// their own, smaller limits (photos 2 MB, documents 5 MB); this is the
// backstop so a missed limit can't fill the database.
const MaxDBFileBytes = 10 << 20

// ErrTooLarge is returned by DB.Put for a file over MaxDBFileBytes.
var ErrTooLarge = errors.New("storage: file too large")

// DB stores files in the stored_files table (migration 14). Hosts without a
// lasting disk (Render free) keep uploads this way; the Storage interface
// stays the same, so an S3/R2 store can replace it later.
type DB struct {
	pool *pgxpool.Pool
}

// NewDB returns a store backed by the stored_files table.
func NewDB(pool *pgxpool.Pool) *DB { return &DB{pool: pool} }

func validKey(key string) error {
	if key == "" || strings.Contains(key, "..") || strings.HasPrefix(key, "/") || strings.Contains(key, "\\") {
		return fmt.Errorf("storage: invalid key %q", key)
	}
	return nil
}

// Put saves r under key, replacing any existing file.
func (d *DB) Put(ctx context.Context, key string, r io.Reader) (int64, error) {
	if err := validKey(key); err != nil {
		return 0, err
	}
	b, err := io.ReadAll(io.LimitReader(r, MaxDBFileBytes+1))
	if err != nil {
		return 0, fmt.Errorf("storage: read: %w", err)
	}
	if len(b) > MaxDBFileBytes {
		return 0, ErrTooLarge
	}
	_, err = d.pool.Exec(ctx, `
		INSERT INTO stored_files (key, content, size) VALUES ($1, $2, $3)
		ON CONFLICT (key) DO UPDATE SET content = EXCLUDED.content, size = EXCLUDED.size`,
		key, b, len(b))
	if err != nil {
		return 0, fmt.Errorf("storage: insert: %w", err)
	}
	return int64(len(b)), nil
}

// Open returns the file for reading. The caller must Close it.
func (d *DB) Open(ctx context.Context, key string) (io.ReadCloser, error) {
	if err := validKey(key); err != nil {
		return nil, err
	}
	var b []byte
	err := d.pool.QueryRow(ctx, `SELECT content FROM stored_files WHERE key = $1`, key).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("storage: select: %w", err)
	}
	return io.NopCloser(bytes.NewReader(b)), nil
}

// Delete removes the file; deleting a missing file is not an error.
func (d *DB) Delete(ctx context.Context, key string) error {
	if err := validKey(key); err != nil {
		return err
	}
	if _, err := d.pool.Exec(ctx, `DELETE FROM stored_files WHERE key = $1`, key); err != nil {
		return fmt.Errorf("storage: delete: %w", err)
	}
	return nil
}
