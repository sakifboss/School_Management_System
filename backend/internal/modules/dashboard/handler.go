package dashboard

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Permission strings guarding each dashboard. The teacher and accountant
// dashboards reuse the permissions of the data they show.
const (
	PermAdmin      = "dashboard:admin"
	PermTeacher    = attendance.PermRead
	PermAccountant = fees.PermRead
)

// Handler maps HTTP to the dashboard service.
type Handler struct {
	svc Service
}

// NewHandler builds the dashboard HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the dashboard endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/dashboard", func(r chi.Router) {
			r.With(auth.RequirePermission(PermAdmin)).Get("/admin", h.admin)
			r.With(auth.RequirePermission(PermTeacher)).Get("/teacher", h.teacher)
			r.With(auth.RequirePermission(PermAccountant)).Get("/accountant", h.accountant)
		})
	})
}

// admin: GET /dashboard/admin[?from=YYYY-MM-DD&to=YYYY-MM-DD]; from/to set
// the period of fees.period (default: this month so far).
func (h *Handler) admin(w http.ResponseWriter, r *http.Request) {
	var o AdminOptions
	d := map[string]any{}
	for name, dst := range map[string]**time.Time{"from": &o.From, "to": &o.To} {
		if v := r.URL.Query().Get(name); v != "" {
			t, err := time.Parse(time.DateOnly, v)
			if err != nil {
				d[name] = "must be a date like 2026-03-01"
				continue
			}
			*dst = &t
		}
	}
	if len(d) > 0 {
		httpx.Error(w, r, errInvalid(d))
		return
	}
	a, err := h.svc.Admin(r.Context(), o)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := adminResponse{
		Date: httpx.NewDate(a.Date), ActiveStudents: a.ActiveStudents, ActiveStaff: a.ActiveStaff, Teachers: a.Teachers,
		OtherStaff: a.OtherStaff, Classes: a.Classes, Sections: a.Sections, Subjects: a.Subjects,
		Attendance: toAttendance(a.Attendance), Fees: toFees(a.Fees),
		FeesPeriod: periodResponse{From: httpx.NewDate(a.FeesPeriod.From), To: httpx.NewDate(a.FeesPeriod.To), collection: toCollection(a.FeesPeriod.Collection)},
		Exams:      examCounts{Draft: a.ExamsDraft, Published: a.ExamsPublished},
		Notices:    toNotices(a.Notices),
		Events:     events.ToResponses(a.Events),
		Activity:   activity.ToResponses(a.Activity),
	}
	httpx.JSON(w, http.StatusOK, out)
}

func (h *Handler) teacher(w http.ResponseWriter, r *http.Request) {
	d, err := h.svc.Teacher(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := teacherResponse{
		Date:       httpx.NewDate(d.Date),
		Staff:      staffRef{ID: d.Staff.ID, EmployeeCode: d.Staff.EmployeeCode, FullName: d.Staff.FullName},
		Sections:   make([]sectionToday, len(d.Sections)),
		Subjects:   make([]subjectRef, len(d.Subjects)),
		DraftExams: make([]examRef, len(d.DraftExams)),
		Notices:    toNotices(d.Notices),
		Events:     events.ToResponses(d.Events),
	}
	for i, s := range d.Sections {
		out.Sections[i] = sectionToday{
			ClassID: s.ClassID, ClassName: s.ClassName, SectionID: s.SectionID, SectionName: s.SectionName,
			ClassTeacher: s.ClassTeacher, Enrolled: s.Enrolled, Marked: s.Marked, Counts: toCounts(s.Counts),
		}
	}
	for i, a := range d.Subjects {
		out.Subjects[i] = subjectRef{
			ClassID: a.ClassID, ClassName: a.ClassName, SectionID: a.SectionID, SectionName: a.SectionName,
			SubjectID: a.SubjectID, SubjectCode: a.SubjectCode, SubjectName: a.SubjectName,
		}
	}
	for i, e := range d.DraftExams {
		out.DraftExams[i] = toExamRef(e)
	}
	httpx.JSON(w, http.StatusOK, out)
}

func (h *Handler) accountant(w http.ResponseWriter, r *http.Request) {
	d, err := h.svc.Accountant(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, accountantResponse{
		Date: httpx.NewDate(d.Date), Fees: toFees(d.Fees), Notices: toNotices(d.Notices), Events: events.ToResponses(d.Events),
	})
}

// ---------------------------------------------------------------- DTOs

type counts struct {
	Present int `json:"present"`
	Absent  int `json:"absent"`
	Late    int `json:"late"`
	Leave   int `json:"leave"`
}

func toCounts(c attendance.Counts) counts {
	return counts{Present: c.Present, Absent: c.Absent, Late: c.Late, Leave: c.Leave}
}

type attendanceResponse struct {
	Sections       int      `json:"sections"`
	SectionsMarked int      `json:"sections_marked"`
	Enrolled       int      `json:"enrolled"`
	Counts         counts   `json:"counts"`
	Unmarked       int      `json:"unmarked"`
	Percentage     *float64 `json:"percentage"`
}

func toAttendance(a AttendanceToday) attendanceResponse {
	return attendanceResponse{
		Sections: a.Sections, SectionsMarked: a.SectionsMarked, Enrolled: a.Enrolled, Counts: toCounts(a.Counts),
		Unmarked: a.Unmarked, Percentage: a.Percentage,
	}
}

type totals struct {
	Invoices       int64 `json:"invoices"`
	TotalPoisha    int64 `json:"total_poisha"`
	DiscountPoisha int64 `json:"discount_poisha"`
	PaidPoisha     int64 `json:"paid_poisha"`
	DuePoisha      int64 `json:"due_poisha"`
}

func toTotals(t fees.DueTotals) totals {
	return totals{Invoices: t.Invoices, TotalPoisha: t.TotalPoisha, DiscountPoisha: t.DiscountPoisha, PaidPoisha: t.PaidPoisha, DuePoisha: t.DuePoisha}
}

type collection struct {
	Count        int              `json:"count"`
	AmountPoisha int64            `json:"amount_poisha"`
	ByMethod     map[string]int64 `json:"by_method"`
}

func toCollection(c Collection) collection {
	if c.ByMethod == nil {
		c.ByMethod = map[string]int64{}
	}
	return collection{Count: c.Count, AmountPoisha: c.AmountPoisha, ByMethod: c.ByMethod}
}

type paymentRef struct {
	ID           uuid.UUID `json:"id"`
	ReceiptNo    string    `json:"receipt_no"`
	InvoiceNo    string    `json:"invoice_no"`
	StudentName  string    `json:"student_name"`
	ClassName    string    `json:"class_name"`
	SectionName  string    `json:"section_name"`
	Roll         int       `json:"roll"`
	AmountPoisha int64     `json:"amount_poisha"`
	Method       string    `json:"method"`
	PaidAt       time.Time `json:"paid_at"`
}

type feesResponse struct {
	Month          string       `json:"month"` // YYYY-MM
	ThisMonth      totals       `json:"this_month"`
	Outstanding    totals       `json:"outstanding"`
	CollectedToday collection   `json:"collected_today"`
	CollectedMonth collection   `json:"collected_month"`
	RecentPayments []paymentRef `json:"recent_payments"`
}

func toFees(f FeesSnapshot) feesResponse {
	out := feesResponse{
		Month: f.Month.Format("2006-01"), ThisMonth: toTotals(f.ThisMonth), Outstanding: toTotals(f.Outstanding),
		CollectedToday: toCollection(f.CollectedToday), CollectedMonth: toCollection(f.CollectedMonth),
		RecentPayments: make([]paymentRef, len(f.RecentPayments)),
	}
	for i, p := range f.RecentPayments {
		out.RecentPayments[i] = paymentRef{
			ID: p.ID, ReceiptNo: p.ReceiptNo, InvoiceNo: p.InvoiceNo, StudentName: p.Student.FullName, ClassName: p.Student.ClassName,
			SectionName: p.Student.SectionName, Roll: p.Student.Roll, AmountPoisha: p.AmountPoisha, Method: p.Method, PaidAt: p.PaidAt,
		}
	}
	return out
}

type examCounts struct {
	Draft     int `json:"draft"`
	Published int `json:"published"`
}

type examRef struct {
	ID        uuid.UUID   `json:"id"`
	Name      string      `json:"name"`
	ClassID   uuid.UUID   `json:"class_id"`
	ClassName string      `json:"class_name"`
	StartDate *httpx.Date `json:"start_date"`
}

func toExamRef(e exams.Exam) examRef {
	out := examRef{ID: e.ID, Name: e.Name, ClassID: e.ClassID, ClassName: e.ClassName}
	if e.StartDate != nil {
		d := httpx.NewDate(*e.StartDate)
		out.StartDate = &d
	}
	return out
}

func toNotices(list []notices.Notice) []notices.NoticeResponse {
	out := make([]notices.NoticeResponse, len(list))
	for i, n := range list {
		out[i] = notices.ToResponse(n)
	}
	return out
}

// periodResponse is the money received in the chosen period. The embedded
// collection's fields (count, amount_poisha, by_method) sit next to from/to.
type periodResponse struct {
	From httpx.Date `json:"from"`
	To   httpx.Date `json:"to"`
	collection
}

type adminResponse struct {
	Date           httpx.Date               `json:"date"`
	ActiveStudents int64                    `json:"active_students"`
	ActiveStaff    int64                    `json:"active_staff"`
	Teachers       int64                    `json:"teachers"`
	OtherStaff     int64                    `json:"other_staff"`
	Classes        int64                    `json:"classes"`
	Sections       int64                    `json:"sections"`
	Subjects       int64                    `json:"subjects"`
	Attendance     attendanceResponse       `json:"attendance_today"`
	Fees           feesResponse             `json:"fees"`
	FeesPeriod     periodResponse           `json:"fees_period"`
	Exams          examCounts               `json:"exams"`
	Notices        []notices.NoticeResponse `json:"notices"`
	Events         []events.EventResponse   `json:"upcoming_events"`
	Activity       []activity.ItemResponse  `json:"recent_activity"`
}

type staffRef struct {
	ID           uuid.UUID `json:"id"`
	EmployeeCode string    `json:"employee_code"`
	FullName     string    `json:"full_name"`
}

type sectionToday struct {
	ClassID      uuid.UUID `json:"class_id"`
	ClassName    string    `json:"class_name"`
	SectionID    uuid.UUID `json:"section_id"`
	SectionName  string    `json:"section_name"`
	ClassTeacher bool      `json:"class_teacher"`
	Enrolled     int       `json:"enrolled"`
	Marked       bool      `json:"attendance_marked"`
	Counts       counts    `json:"counts"`
}

type subjectRef struct {
	ClassID     uuid.UUID `json:"class_id"`
	ClassName   string    `json:"class_name"`
	SectionID   uuid.UUID `json:"section_id"`
	SectionName string    `json:"section_name"`
	SubjectID   uuid.UUID `json:"subject_id"`
	SubjectCode string    `json:"subject_code"`
	SubjectName string    `json:"subject_name"`
}

type teacherResponse struct {
	Date       httpx.Date               `json:"date"`
	Staff      staffRef                 `json:"staff"`
	Sections   []sectionToday           `json:"sections"`
	Subjects   []subjectRef             `json:"subjects"`
	DraftExams []examRef                `json:"draft_exams"`
	Notices    []notices.NoticeResponse `json:"notices"`
	Events     []events.EventResponse   `json:"upcoming_events"`
}

type accountantResponse struct {
	Date    httpx.Date               `json:"date"`
	Fees    feesResponse             `json:"fees"`
	Notices []notices.NoticeResponse `json:"notices"`
	Events  []events.EventResponse   `json:"upcoming_events"`
}
