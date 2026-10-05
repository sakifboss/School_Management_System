package staff

import (
	"net/http"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the staff service.
type Handler struct {
	svc Service
}

// NewHandler builds the staff HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// queryUUID reads an optional UUID query parameter into dst.
func queryUUID(r *http.Request, name string, dst **uuid.UUID, bad map[string]any) {
	v := r.URL.Query().Get(name)
	if v == "" {
		return
	}
	id, err := uuid.Parse(v)
	if err != nil {
		bad[name] = "must be a valid UUID"
		return
	}
	*dst = &id
}

func (h *Handler) listStaff(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := StaffFilter{StaffType: q.Get("staff_type"), Status: q.Get("status"), Search: q.Get("q")}
	bad := map[string]any{}
	if f.StaffType != "" && !staffTypes[f.StaffType] {
		bad["staff_type"] = "must be one of: teacher admin accountant librarian support"
	}
	if !statuses[f.Status] {
		bad["status"] = "must be one of: active on_leave resigned retired"
	}
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListStaff(r.Context(), f, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toStaffResponse), p, total))
}

func (h *Handler) createStaff(w http.ResponseWriter, r *http.Request) {
	var req createStaffRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.CreateStaff(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toStaffResponse(s))
}

func (h *Handler) getStaff(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.GetStaff(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toProfileResponse(p))
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.MyProfile(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toProfileResponse(p))
}

func (h *Handler) updateStaff(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req staffBody
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.UpdateStaff(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStaffResponse(s))
}

func (h *Handler) deleteStaff(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteStaff(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *Handler) createAccount(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req accountRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.CreateAccount(r.Context(), id, AccountInput{Email: req.Email, Password: req.Password})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toStaffResponse(s))
}

// ------------------------------------------------------------ assignments

func (h *Handler) listAssignments(w http.ResponseWriter, r *http.Request) {
	var f AssignmentFilter
	bad := map[string]any{}
	queryUUID(r, "academic_year_id", &f.AcademicYearID, bad)
	queryUUID(r, "staff_id", &f.StaffID, bad)
	queryUUID(r, "class_id", &f.ClassID, bad)
	queryUUID(r, "section_id", &f.SectionID, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	list, err := h.svc.ListAssignments(r.Context(), f)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, assignmentsResponse{Data: mapSlice(list, toAssignmentResponse)})
}

func (h *Handler) createAssignment(w http.ResponseWriter, r *http.Request) {
	var req assignmentRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, err := h.svc.CreateAssignment(r.Context(), AssignmentInput{
		StaffID: uuid.MustParse(req.StaffID), SectionID: uuid.MustParse(req.SectionID),
		SubjectID: uuid.MustParse(req.SubjectID), AcademicYearID: optUUID(req.AcademicYearID),
	})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toAssignmentResponse(a))
}

func (h *Handler) deleteAssignment(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteAssignment(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *Handler) setSectionAssignments(w http.ResponseWriter, r *http.Request) {
	sectionID, err := httpx.PathUUID(r, "sectionId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req sectionAssignmentsRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	items := make([]SectionSubjectTeacher, len(req.Items))
	for i, it := range req.Items {
		items[i] = SectionSubjectTeacher{SubjectID: uuid.MustParse(it.SubjectID), StaffID: optUUID(it.StaffID)}
	}
	list, err := h.svc.SetSectionAssignments(r.Context(), sectionID, optUUID(req.AcademicYearID), items)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, assignmentsResponse{Data: mapSlice(list, toAssignmentResponse)})
}

// --------------------------------------------------------- class teachers

func (h *Handler) listClassTeachers(w http.ResponseWriter, r *http.Request) {
	var yearID *uuid.UUID
	bad := map[string]any{}
	queryUUID(r, "academic_year_id", &yearID, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	list, err := h.svc.ListClassTeachers(r.Context(), yearID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, classTeachersResponse{Data: mapSlice(list, toClassTeacherResponse)})
}

func (h *Handler) setClassTeacher(w http.ResponseWriter, r *http.Request) {
	sectionID, err := httpx.PathUUID(r, "sectionId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req classTeacherRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	ct, err := h.svc.SetClassTeacher(r.Context(), sectionID, uuid.MustParse(req.StaffID), optUUID(req.AcademicYearID))
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toClassTeacherResponse(ct))
}

func (h *Handler) removeClassTeacher(w http.ResponseWriter, r *http.Request) {
	sectionID, err := httpx.PathUUID(r, "sectionId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var yearID *uuid.UUID
	bad := map[string]any{}
	queryUUID(r, "academic_year_id", &yearID, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	if err := h.svc.RemoveClassTeacher(r.Context(), sectionID, yearID); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}
