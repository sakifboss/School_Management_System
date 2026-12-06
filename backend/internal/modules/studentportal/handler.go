package studentportal

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler serves the Student panel endpoints.
type Handler struct{ svc Service }

func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts /student/*. Every route needs portal:student; none takes an id.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	r.Route("/student", func(r chi.Router) {
		r.Use(authn, auth.RequirePermission(PermStudent))
		r.Get("/me", h.profile)
		r.Get("/attendance", h.attendance)
		r.Get("/routine", h.routine)
		r.Get("/dashboard", h.dashboard)
	})
}

func (h *Handler) profile(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.Profile(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToProfileResponse(p))
}

func (h *Handler) attendance(w http.ResponseWriter, r *http.Request) {
	month, err := ParseMonth(r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, err := h.svc.Attendance(r.Context(), month)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToAttendanceResponse(a))
}

// ParseMonth reads ?month=YYYY-MM (zero time when absent; 422 when malformed).
func ParseMonth(r *http.Request) (time.Time, error) {
	v := r.URL.Query().Get("month")
	if v == "" {
		return time.Time{}, nil
	}
	m, err := time.Parse("2006-01", v)
	if err != nil {
		return time.Time{}, httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
			WithDetails(map[string]any{"month": "must be YYYY-MM"})
	}
	return m, nil
}

func (h *Handler) routine(w http.ResponseWriter, r *http.Request) {
	rt, err := h.svc.Routine(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToRoutineResponse(rt))
}

func (h *Handler) dashboard(w http.ResponseWriter, r *http.Request) {
	d, err := h.svc.Dashboard(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToDashboardResponse(d))
}

// ------------------------------------------------------------------ DTOs
//
// Exported so the Parents panel (parentportal) answers with the same shapes.

type EnrollmentResponse struct {
	ID               uuid.UUID `json:"id"`
	AcademicYearID   uuid.UUID `json:"academic_year_id"`
	AcademicYearName string    `json:"academic_year_name"`
	ClassID          uuid.UUID `json:"class_id"`
	ClassName        string    `json:"class_name"`
	SectionID        uuid.UUID `json:"section_id"`
	SectionName      string    `json:"section_name"`
	Roll             int       `json:"roll"`
}

func ToEnrollment(e *students.Enrollment) *EnrollmentResponse {
	if e == nil {
		return nil
	}
	return &EnrollmentResponse{
		ID: e.ID, AcademicYearID: e.AcademicYearID, AcademicYearName: e.AcademicYearName,
		ClassID: e.ClassID, ClassName: e.ClassName, SectionID: e.SectionID, SectionName: e.SectionName, Roll: e.Roll,
	}
}

type GuardianResponse struct {
	FullName   string `json:"full_name"`
	FullNameBn string `json:"full_name_bn"`
	Relation   string `json:"relation"`
	Phone      string `json:"phone"`
	IsPrimary  bool   `json:"is_primary"`
}

// StudentRef is who the student is (dashboard header).
type StudentRef struct {
	ID          uuid.UUID `json:"id"`
	StudentCode string    `json:"student_code"`
	FullName    string    `json:"full_name"`
	FullNameBn  string    `json:"full_name_bn"`
	HasPhoto    bool      `json:"has_photo"`
}

func ToStudentRef(s students.Student) StudentRef {
	return StudentRef{ID: s.ID, StudentCode: s.StudentCode, FullName: s.FullName, FullNameBn: s.FullNameBn, HasPhoto: s.PhotoKey != nil}
}

// ProfileResponse is the student's own record. Office-only data (birth
// registration number, documents, guardians' NID) is left out.
type ProfileResponse struct {
	StudentRef
	DateOfBirth      *httpx.Date          `json:"date_of_birth"`
	Gender           string               `json:"gender"`
	BloodGroup       string               `json:"blood_group"`
	Religion         string               `json:"religion"`
	Phone            string               `json:"phone"`
	Email            *string              `json:"email"`
	PresentAddress   string               `json:"present_address"`
	PermanentAddress string               `json:"permanent_address"`
	AdmissionDate    httpx.Date           `json:"admission_date"`
	Status           string               `json:"status"`
	Enrollment       *EnrollmentResponse  `json:"enrollment"`
	Guardians        []GuardianResponse   `json:"guardians"`
	Enrollments      []EnrollmentResponse `json:"enrollments"`
}

func ToProfileResponse(p Profile) ProfileResponse {
	s := p.Student
	out := ProfileResponse{
		StudentRef: ToStudentRef(s), Gender: s.Gender, BloodGroup: s.BloodGroup, Religion: s.Religion,
		Phone: s.Phone, Email: s.Email, PresentAddress: s.PresentAddress, PermanentAddress: s.PermanentAddress,
		AdmissionDate: httpx.NewDate(s.AdmissionDate), Status: s.Status, Enrollment: ToEnrollment(p.Enrollment),
		Guardians: make([]GuardianResponse, len(p.Guardians)), Enrollments: make([]EnrollmentResponse, len(p.Enrollments)),
	}
	if s.DateOfBirth != nil {
		d := httpx.NewDate(*s.DateOfBirth)
		out.DateOfBirth = &d
	}
	for i, g := range p.Guardians {
		out.Guardians[i] = GuardianResponse{FullName: g.FullName, FullNameBn: g.FullNameBn, Relation: g.Relation, Phone: g.Phone, IsPrimary: g.IsPrimary}
	}
	for i := range p.Enrollments {
		out.Enrollments[i] = *ToEnrollment(&p.Enrollments[i])
	}
	return out
}

type CountsResponse struct {
	Present    int      `json:"present"`
	Absent     int      `json:"absent"`
	Late       int      `json:"late"`
	Leave      int      `json:"leave"`
	Marked     int      `json:"marked"` // days with a record ("total classes")
	Percentage *float64 `json:"percentage"`
}

func toCounts(c attendance.Counts) CountsResponse {
	out := CountsResponse{Present: c.Present, Absent: c.Absent, Late: c.Late, Leave: c.Leave, Marked: c.Marked()}
	if pct, ok := attendance.Percentage(c); ok {
		out.Percentage = &pct
	}
	return out
}

type SummaryResponse struct {
	From   *httpx.Date    `json:"from"` // null: nothing to count yet
	To     *httpx.Date    `json:"to"`
	Counts CountsResponse `json:"counts"`
}

func toSummary(s Summary) SummaryResponse {
	out := SummaryResponse{Counts: toCounts(s.Counts)}
	if !s.From.IsZero() {
		f, t := httpx.NewDate(s.From), httpx.NewDate(s.To)
		out.From, out.To = &f, &t
	}
	return out
}

type DayResponse struct {
	Date    httpx.Date `json:"date"`
	Status  string     `json:"status"`
	Remarks string     `json:"remarks"`
}

type AttendanceResponse struct {
	Month      string              `json:"month"` // YYYY-MM
	Enrollment *EnrollmentResponse `json:"enrollment"`
	Days       []DayResponse       `json:"days"`
	Summary    SummaryResponse     `json:"summary"`
	Year       SummaryResponse     `json:"year"`
	YearName   string              `json:"academic_year_name"`
}

func ToAttendanceResponse(a Attendance) AttendanceResponse {
	out := AttendanceResponse{
		Month: a.Month.Format("2006-01"), Enrollment: ToEnrollment(&a.Enrollment),
		Days:    make([]DayResponse, len(a.Days)),
		Summary: toSummary(Summary{From: a.From, To: a.To, Counts: a.Counts}),
		Year:    toSummary(a.Year), YearName: a.YearName,
	}
	for i, d := range a.Days {
		out.Days[i] = DayResponse{Date: httpx.NewDate(d.Date), Status: d.Status, Remarks: d.Remarks}
	}
	return out
}

type NextClassResponse struct {
	Date  httpx.Date              `json:"date"`
	Entry timetable.EntryResponse `json:"entry"`
}

func toNext(n *timetable.NextClass) *NextClassResponse {
	if n == nil {
		return nil
	}
	return &NextClassResponse{Date: httpx.NewDate(n.Date), Entry: timetable.ToEntryResponse(n.Entry)}
}

func toEntries(list []timetable.Entry) []timetable.EntryResponse {
	out := make([]timetable.EntryResponse, len(list))
	for i, e := range list {
		out[i] = timetable.ToEntryResponse(e)
	}
	return out
}

type RoutineResponse struct {
	Date         httpx.Date                 `json:"date"`
	Today        string                     `json:"today"` // day code: sat..fri
	Name         string                     `json:"name"`  // "Class 6 · A"
	Enrollment   *EnrollmentResponse        `json:"enrollment"`
	Days         []string                   `json:"days"`
	Periods      []timetable.PeriodResponse `json:"periods"`
	Entries      []timetable.EntryResponse  `json:"entries"`
	TodayClasses []timetable.EntryResponse  `json:"today_classes"`
	NextClass    *NextClassResponse         `json:"next_class"`
}

func ToRoutineResponse(r Routine) RoutineResponse {
	out := RoutineResponse{
		Date: httpx.NewDate(r.Date), Today: timetable.DayCode(r.Date), Name: r.View.Name, Enrollment: ToEnrollment(&r.Enrollment),
		Days: r.View.Days, Periods: make([]timetable.PeriodResponse, len(r.View.Periods)),
		Entries: toEntries(r.View.Entries), TodayClasses: toEntries(r.TodayClasses), NextClass: toNext(r.NextClass),
	}
	if out.Days == nil {
		out.Days = []string{}
	}
	for i, p := range r.View.Periods {
		out.Periods[i] = timetable.ToPeriodResponse(p)
	}
	return out
}

type DashboardResponse struct {
	Date         httpx.Date                `json:"date"`
	Student      StudentRef                `json:"student"`
	Enrollment   *EnrollmentResponse       `json:"enrollment"`
	TodayStatus  *string                   `json:"today_status"` // null: not marked today
	Month        SummaryResponse           `json:"attendance_month"`
	Year         SummaryResponse           `json:"attendance_year"`
	TodayClasses []timetable.EntryResponse `json:"today_classes"`
	NextClass    *NextClassResponse        `json:"next_class"`
	Notices      []notices.NoticeResponse  `json:"notices"`
	Events       []events.EventResponse    `json:"upcoming_events"`
}

func ToDashboardResponse(d Dashboard) DashboardResponse {
	out := DashboardResponse{
		Date: httpx.NewDate(d.Date), Student: ToStudentRef(d.Profile.Student), Enrollment: ToEnrollment(d.Enrollment),
		Month: toSummary(d.Month), Year: toSummary(d.Year),
		TodayClasses: toEntries(d.TodayClasses), NextClass: toNext(d.NextClass),
		Notices: make([]notices.NoticeResponse, len(d.Notices)), Events: events.ToResponses(d.Events),
	}
	if d.TodayStatus != "" {
		st := d.TodayStatus
		out.TodayStatus = &st
	}
	for i, n := range d.Notices {
		out.Notices[i] = notices.ToResponse(n)
	}
	return out
}
