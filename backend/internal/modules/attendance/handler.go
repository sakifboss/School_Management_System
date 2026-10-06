package attendance

import (
	"encoding/csv"
	"fmt"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the attendance service.
type Handler struct {
	svc Service
}

// NewHandler builds the attendance HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the attendance endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/attendance", func(r chi.Router) {
			r.With(read).Get("/sections/{sectionId}", h.register)
			// write = attendance:write; the service additionally requires
			// attendance:edit_past for days before today.
			r.With(write).Put("/sections/{sectionId}", h.mark)
			r.With(read).Get("/reports/daily", h.daily)
			r.With(read).Get("/reports/monthly", h.monthly)
			r.With(read).Get("/enrollments/{id}", h.student)
		})
	})
}

// queryDate parses ?name=YYYY-MM-DD, defaulting to def.
func queryDate(r *http.Request, name string, def time.Time) (time.Time, error) {
	v := r.URL.Query().Get(name)
	if v == "" {
		return def, nil
	}
	t, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return time.Time{}, errInvalid(map[string]any{name: "must look like 2026-03-10"})
	}
	return t, nil
}

func (h *Handler) register(w http.ResponseWriter, r *http.Request) {
	sectionID, err := httpx.PathUUID(r, "sectionId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	date, err := queryDate(r, "date", h.svc.Today())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	reg, err := h.svc.Register(r.Context(), sectionID, date)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toRegisterResponse(reg))
}

func (h *Handler) mark(w http.ResponseWriter, r *http.Request) {
	sectionID, err := httpx.PathUUID(r, "sectionId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req markRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	date := h.svc.Today()
	if req.Date != nil {
		date = req.Date.Time
	}
	reg, err := h.svc.Mark(r.Context(), sectionID, date, req.records())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toRegisterResponse(reg))
}

func (h *Handler) daily(w http.ResponseWriter, r *http.Request) {
	date, err := queryDate(r, "date", h.svc.Today())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var classID *uuid.UUID
	if v := r.URL.Query().Get("class_id"); v != "" {
		id, err := uuid.Parse(v)
		if err != nil {
			httpx.Error(w, r, errInvalid(map[string]any{"class_id": "must be a valid UUID"}))
			return
		}
		classID = &id
	}
	rows, err := h.svc.DailyReport(r.Context(), date, classID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toDailyReportResponse(httpx.NewDate(date), rows))
}

func (h *Handler) monthly(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	bad := map[string]any{}
	sectionID, err := uuid.Parse(q.Get("section_id"))
	if err != nil {
		bad["section_id"] = "is required and must be a valid UUID"
	}
	month := h.svc.Today()
	if v := q.Get("month"); v != "" {
		if month, err = time.Parse("2006-01", v); err != nil {
			bad["month"] = "must look like 2026-03"
		}
	}
	format := q.Get("format")
	if format != "" && format != "json" && format != "csv" {
		bad["format"] = "must be json or csv"
	}
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}

	rep, err := h.svc.MonthlyReport(r.Context(), sectionID, month)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if format == "csv" {
		writeMonthlyCSV(w, rep)
		return
	}
	httpx.JSON(w, http.StatusOK, toMonthlyReportResponse(rep))
}

// writeMonthlyCSV streams the monthly report as a CSV that opens correctly
// in Excel (UTF-8 BOM so Bangla names display properly).
func writeMonthlyCSV(w http.ResponseWriter, rep MonthlyReport) {
	name := fmt.Sprintf("attendance-%s-%s-%s.csv", slug(rep.ClassName), slug(rep.SectionName), rep.Month.Format("2006-01"))
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = w.Write([]byte("\xEF\xBB\xBF"))

	cw := csv.NewWriter(w)
	_ = cw.Write([]string{"roll", "student_code", "name", "name_bn", "present", "absent", "late", "leave", "marked_days", "percentage"})
	for _, row := range rep.Rows {
		pct := ""
		if p, ok := Percentage(row.Counts); ok {
			pct = strconv.FormatFloat(p, 'f', 2, 64)
		}
		_ = cw.Write([]string{
			strconv.Itoa(row.Roll), row.StudentCode, row.FullName, row.FullNameBn,
			strconv.Itoa(row.Counts.Present), strconv.Itoa(row.Counts.Absent), strconv.Itoa(row.Counts.Late),
			strconv.Itoa(row.Counts.Leave), strconv.Itoa(row.Counts.Marked()), pct,
		})
	}
	cw.Flush()
}

// slug makes a filename-safe lowercase token: "Class 6" -> "class-6".
func slug(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	return strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			return r
		default:
			return '-'
		}
	}, s)
}

func (h *Handler) student(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	// Default range: the current month so far.
	today := h.svc.Today()
	from, err := queryDate(r, "from", time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC))
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	to, err := queryDate(r, "to", today)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, err := h.svc.StudentAttendance(r.Context(), id, from, to)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStudentAttendanceResponse(a))
}
