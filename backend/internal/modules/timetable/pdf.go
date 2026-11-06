package timetable

import (
	"bytes"
	"context"
	"embed"
	"fmt"
	"html/template"
	"io"
	"strings"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
)

//go:embed templates
var templateFS embed.FS

var routineTmpl = template.Must(template.New("routine.html").Funcs(template.FuncMap{
	"clock": FormatClock,
	"day":   func(d string) string { return DayNames[d] },
}).ParseFS(templateFS, "templates/routine.html"))

// cell is what one day x period square of the PDF shows.
type cell struct {
	Break   bool
	Entries []Entry
}

// RoutineHTML lays a routine out as a grid: one row per day, one column per
// period (breaks shaded). Exported so tests can check it without Chrome.
func RoutineHTML(school SchoolInfo, v View) (string, error) {
	byKey := map[string][]Entry{}
	for _, e := range v.Entries {
		k := e.Day + "|" + e.PeriodID.String()
		byKey[k] = append(byKey[k], e)
	}
	rows := make([][]cell, len(v.Days))
	for i, d := range v.Days {
		rows[i] = make([]cell, len(v.Periods))
		for j, p := range v.Periods {
			rows[i][j] = cell{Break: p.IsBreak, Entries: byKey[d+"|"+p.ID.String()]}
		}
	}
	var buf bytes.Buffer
	err := routineTmpl.Execute(&buf, struct {
		School  SchoolInfo
		View    View
		Rows    [][]cell
		FontURL template.URL
	}{school, v, rows, template.URL(pdf.BanglaFontDataURL())}) //nolint:gosec // G203: embedded font we ship
	if err != nil {
		return "", fmt.Errorf("render routine html: %w", err)
	}
	return buf.String(), nil
}

// routineFilename is "routine-class-6-a.pdf", "routine-karim-hossain.pdf"...
func routineFilename(v View) string {
	slug := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			return r
		default:
			return '-'
		}
	}, strings.ToLower(v.Name))
	for strings.Contains(slug, "--") {
		slug = strings.ReplaceAll(slug, "--", "-")
	}
	return "routine-" + strings.Trim(slug, "-") + ".pdf"
}

func (s *service) PDF(ctx context.Context, f ViewFilter) (string, io.Reader, error) {
	if s.pdf == nil {
		return "", nil, ErrPDFUnavailable
	}
	v, err := s.View(ctx, f)
	if err != nil {
		return "", nil, err
	}
	var school SchoolInfo
	if s.schools != nil {
		if school, err = s.schools(ctx); err != nil {
			return "", nil, err
		}
	}
	html, err := RoutineHTML(school, v)
	if err != nil {
		return "", nil, err
	}
	b, err := s.pdf.RenderPDF(ctx, html)
	if err != nil {
		return "", nil, err
	}
	return routineFilename(v), bytes.NewReader(b), nil
}
