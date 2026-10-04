// Package migrations embeds the SQL migration files so tests (and, later,
// the binary itself) can apply them without reading from disk.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
