package pdf_test

import (
	"bytes"
	"context"
	"os"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
)

// Needs a running headless Chrome: docker compose up -d headless-shell
// and CHROME_URL=ws://localhost:19222 (CI starts one as a service).
func TestChromeRendersPDF(t *testing.T) {
	url := os.Getenv("CHROME_URL")
	if url == "" {
		t.Skip("CHROME_URL not set; skipping headless Chrome test")
	}
	out, err := pdf.NewChrome(url).RenderPDF(context.Background(), `<html><body><h1>Hello</h1><p>Bangla text</p></body></html>`)
	require.NoError(t, err)
	require.True(t, bytes.HasPrefix(out, []byte("%PDF-")), "output is a PDF")
	require.Greater(t, len(out), 500)
}
