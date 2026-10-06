package exams

import (
	"bytes"
	"context"
	"embed"
	"encoding/base64"
	"fmt"
	"html/template"
	"io"
	"strings"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/gpa"
)

//go:embed templates/marksheet.html templates/NotoSansBengali.ttf
var templateFS embed.FS

// marksheetTmpl is parsed once at startup; template.Must panics on a broken
// template, which a test catches long before production.
var marksheetTmpl = template.Must(template.New("marksheet.html").Funcs(template.FuncMap{
	"gpa": gpa.GPAString,
	"deref": func(p *int) int {
		if p == nil {
			return 0
		}
		return *p
	},
	// part prints obtained marks for a part, "—" when the subject has no
	// such part, and "" for an absent student.
	"part": func(v *int, full int, absent bool) string {
		switch {
		case full == 0:
			return "—"
		case absent || v == nil:
			return ""
		default:
			return fmt.Sprint(*v)
		}
	},
}).ParseFS(templateFS, "templates/marksheet.html"))

// fontURL is the Bangla font as a data: URL. template.URL tells html/template
// the value is trusted (we built it), so it isn't escaped away.
var fontURL = func() template.URL {
	b, err := templateFS.ReadFile("templates/NotoSansBengali.ttf")
	if err != nil {
		panic(err)
	}
	return template.URL("data:font/ttf;base64," + base64.StdEncoding.EncodeToString(b)) //nolint:gosec // G203: embedded font we ship
}()

// MarksheetHTML renders the marksheet page (also handy for previews/tests).
func MarksheetHTML(ms Marksheet) (string, error) {
	var buf bytes.Buffer
	err := marksheetTmpl.Execute(&buf, struct {
		Marksheet
		FontURL template.URL
	}{ms, fontURL})
	if err != nil {
		return "", fmt.Errorf("render marksheet html: %w", err)
	}
	return buf.String(), nil
}

func renderMarksheetPDF(ctx context.Context, r PDFRenderer, ms Marksheet) (string, io.Reader, error) {
	html, err := MarksheetHTML(ms)
	if err != nil {
		return "", nil, err
	}
	b, err := r.RenderPDF(ctx, html)
	if err != nil {
		return "", nil, err
	}
	name := fmt.Sprintf("marksheet-%s-%s.pdf", slug(ms.Exam.Name), slug(ms.StudentCode))
	return name, bytes.NewReader(b), nil
}

// slug makes a filename-safe lowercase token: "Half Yearly" -> "half-yearly".
func slug(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	return strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			return r
		}
		return '-'
	}, s)
}
