package storage_test

import (
	"bytes"
	"context"
	"io"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestDB(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	ctx := context.Background()
	s := storage.NewDB(pool)
	var _ storage.Storage = s

	n, err := s.Put(ctx, "schools/a/doc.txt", strings.NewReader("hello"))
	require.NoError(t, err)
	assert.EqualValues(t, 5, n)

	read := func() string {
		f, err := s.Open(ctx, "schools/a/doc.txt")
		require.NoError(t, err)
		b, _ := io.ReadAll(f)
		require.NoError(t, f.Close())
		return string(b)
	}
	assert.Equal(t, "hello", read())

	_, err = s.Put(ctx, "schools/a/doc.txt", strings.NewReader("bye"))
	require.NoError(t, err)
	assert.Equal(t, "bye", read(), "a second Put replaces the file")

	require.NoError(t, s.Delete(ctx, "schools/a/doc.txt"))
	require.NoError(t, s.Delete(ctx, "schools/a/doc.txt"), "deleting twice is fine")
	_, err = s.Open(ctx, "schools/a/doc.txt")
	assert.ErrorIs(t, err, storage.ErrNotFound)

	for _, bad := range []string{"", "../escape.txt", "a/../../b", "/abs", `a\b`} {
		_, err := s.Put(ctx, bad, strings.NewReader("x"))
		assert.Error(t, err, bad)
	}

	big := bytes.Repeat([]byte("x"), storage.MaxDBFileBytes+1)
	_, err = s.Put(ctx, "schools/a/big.bin", bytes.NewReader(big))
	assert.ErrorIs(t, err, storage.ErrTooLarge)
	_, err = s.Open(ctx, "schools/a/big.bin")
	assert.ErrorIs(t, err, storage.ErrNotFound, "a refused file is not saved")
}
