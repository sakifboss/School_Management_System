package exams

import (
	"context"
	"io"
	"net/http"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// SchoolInfo is printed on marksheets.
type SchoolInfo struct {
	Name    string
	Address string
	Phone   string
}

// Schools provides the current school's details (auth module).
type Schools interface {
	CurrentSchool(ctx context.Context) (SchoolInfo, error)
}

// SchoolsFunc adapts a function to Schools (main.go wraps the auth module).
type SchoolsFunc func(ctx context.Context) (SchoolInfo, error)

func (f SchoolsFunc) CurrentSchool(ctx context.Context) (SchoolInfo, error) { return f(ctx) }

// PDFRenderer turns a self-contained HTML page into PDF bytes.
type PDFRenderer interface {
	RenderPDF(ctx context.Context, html string) ([]byte, error)
}

// ErrPDFUnavailable is returned when no renderer is configured.
var ErrPDFUnavailable = httpx.NewError(http.StatusServiceUnavailable, "pdf_unavailable", "PDF rendering is not configured")

// MarksheetPDF renders a student's marksheet as a PDF.
func (s *service) MarksheetPDF(ctx context.Context, examID, enrollmentID uuid.UUID) (string, io.Reader, error) {
	if s.pdf == nil {
		return "", nil, ErrPDFUnavailable
	}
	ms, err := s.StudentResult(ctx, examID, enrollmentID)
	if err != nil {
		return "", nil, err
	}
	return renderMarksheetPDF(ctx, s.pdf, ms)
}
