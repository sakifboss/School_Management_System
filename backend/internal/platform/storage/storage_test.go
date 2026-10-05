package storage_test

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
)

func TestLocal(t *testing.T) {
	ctx := context.Background()
	s, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)

	n, err := s.Put(ctx, "schools/a/doc.txt", strings.NewReader("hello"))
	require.NoError(t, err)
	assert.EqualValues(t, 5, n)

	f, err := s.Open(ctx, "schools/a/doc.txt")
	require.NoError(t, err)
	b, _ := io.ReadAll(f)
	require.NoError(t, f.Close())
	assert.Equal(t, "hello", string(b))

	// Overwrite
	_, err = s.Put(ctx, "schools/a/doc.txt", strings.NewReader("bye"))
	require.NoError(t, err)

	require.NoError(t, s.Delete(ctx, "schools/a/doc.txt"))
	require.NoError(t, s.Delete(ctx, "schools/a/doc.txt"), "deleting twice is fine")
	_, err = s.Open(ctx, "schools/a/doc.txt")
	assert.ErrorIs(t, err, storage.ErrNotFound)

	for _, bad := range []string{"", "../escape.txt", "a/../../b", "/abs", `a\b`} {
		_, err := s.Put(ctx, bad, strings.NewReader("x"))
		assert.Error(t, err, bad)
	}
}
