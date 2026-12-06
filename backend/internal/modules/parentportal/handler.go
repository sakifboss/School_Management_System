package parentportal

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler serves the Parents panel endpoints.
type Handler struct{ svc Service }

// NewHandler builds the Parents panel handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts /parent/*. Every route needs portal:guardian; a child id is
// only accepted for the guardian's own linked children (404 otherwise).
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	r.Route("/parent", func(r chi.Router) {
		r.Use(authn, auth.RequirePermission(PermGuardian))
		r.Get("/me", h.me)
		r.Get("/dashboard", h.dashboard)
		r.Get("/children/{id}", h.child)
		r.Get("/children/{id}/attendance", h.attendance)
		r.Get("/children/{id}/routine", h.routine)
		r.Get("/children/{id}/results", h.results)
		r.Get("/children/{id}/results/{examId}", h.marksheet)
		r.Get("/children/{id}/results/{examId}/marksheet.pdf", h.marksheetPDF)
		r.Get("/children/{id}/fees", h.fees)
		r.Get("/children/{id}/payments/{paymentId}/receipt.pdf", h.receiptPDF)
		r.Get("/notices", h.notices)
		r.Get("/notices/{id}", h.notice)
		r.Get("/notices/{id}/attachments/{attachmentId}", h.noticeAttachment)
	})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	m, err := h.svc.Me(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toMeResponse(m))
}

func (h *Handler) dashboard(w http.ResponseWriter, r *http.Request) {
	var id *uuid.UUID
	if v := r.URL.Query().Get("student_id"); v != "" {
		u, err := uuid.Parse(v)
		if err != nil {
			httpx.Error(w, r, httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").
				WithDetails(map[string]any{"student_id": "must be a UUID"}))
			return
		}
		id = &u
	}
	d, err := h.svc.Dashboard(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toDashboardResponse(d))
}

func (h *Handler) child(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.Child(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, studentportal.ToProfileResponse(p))
}

func (h *Handler) attendance(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	month, err := studentportal.ParseMonth(r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, err := h.svc.ChildAttendance(r.Context(), id, month)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, studentportal.ToAttendanceResponse(a))
}

func (h *Handler) routine(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	rt, err := h.svc.ChildRoutine(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, studentportal.ToRoutineResponse(rt))
}

// ------------------------------------------------------------------ DTOs

// guardianResponse is the guardian's own record (no NID: the panel doesn't need it).
type guardianResponse struct {
	ID         uuid.UUID `json:"id"`
	FullName   string    `json:"full_name"`
	FullNameBn string    `json:"full_name_bn"`
	Phone      string    `json:"phone"`
	Email      *string   `json:"email"`
	Occupation string    `json:"occupation"`
	Address    string    `json:"address"`
}

func toGuardian(g students.Guardian) guardianResponse {
	return guardianResponse{ID: g.ID, FullName: g.FullName, FullNameBn: g.FullNameBn, Phone: g.Phone, Email: g.Email,
		Occupation: g.Occupation, Address: g.Address}
}

// childResponse is one linked child in the child switcher and "My children".
type childResponse struct {
	studentportal.StudentRef
	Status     string                            `json:"status"`
	Relation   string                            `json:"relation"`
	IsPrimary  bool                              `json:"is_primary"`
	Enrollment *studentportal.EnrollmentResponse `json:"enrollment"`
}

func toChildren(list []students.Child) []childResponse {
	out := make([]childResponse, len(list))
	for i, c := range list {
		out[i] = childResponse{
			StudentRef: studentportal.ToStudentRef(c.Student), Status: c.Status,
			Relation: c.Relation, IsPrimary: c.IsPrimary, Enrollment: studentportal.ToEnrollment(c.Enrollment),
		}
	}
	return out
}

type meResponse struct {
	guardianResponse
	Children []childResponse `json:"children"`
}

func toMeResponse(m Me) meResponse {
	return meResponse{guardianResponse: toGuardian(m.Guardian), Children: toChildren(m.Children)}
}

type dashboardResponse struct {
	Date      httpx.Date                       `json:"date"`
	Guardian  guardianResponse                 `json:"guardian"`
	Children  []childResponse                  `json:"children"`
	StudentID *uuid.UUID                       `json:"student_id"`
	Child     *studentportal.DashboardResponse `json:"child"`
}

func toDashboardResponse(d Dashboard) dashboardResponse {
	out := dashboardResponse{
		Date: httpx.NewDate(d.Date), Guardian: toGuardian(d.Guardian), Children: toChildren(d.Children), StudentID: d.StudentID,
	}
	if d.Child != nil {
		c := studentportal.ToDashboardResponse(*d.Child)
		out.Child = &c
	}
	return out
}
