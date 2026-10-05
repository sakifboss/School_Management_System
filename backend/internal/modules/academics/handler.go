package academics

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the academics service: parse + validate -> service -> DTO.
type Handler struct {
	svc Service
}

// NewHandler builds the academics HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// ------------------------------------------------------- academic years

func (h *Handler) listYears(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListAcademicYears(r.Context(), p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toYearResponse), p, total))
}

func (h *Handler) getYear(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	y, err := h.svc.GetAcademicYear(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toYearResponse(y))
}

func (h *Handler) getActiveYear(w http.ResponseWriter, r *http.Request) {
	y, err := h.svc.GetActiveAcademicYear(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toYearResponse(y))
}

func (h *Handler) createYear(w http.ResponseWriter, r *http.Request) {
	var req academicYearRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	y, err := h.svc.CreateAcademicYear(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toYearResponse(y))
}

func (h *Handler) updateYear(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req academicYearRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	y, err := h.svc.UpdateAcademicYear(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toYearResponse(y))
}

func (h *Handler) activateYear(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	y, err := h.svc.ActivateAcademicYear(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toYearResponse(y))
}

func (h *Handler) deleteYear(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteAcademicYear(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// -------------------------------------------------------------- classes

func (h *Handler) listClasses(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListClasses(r.Context(), p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toClassResponse), p, total))
}

func (h *Handler) getClass(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	c, err := h.svc.GetClass(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toClassResponse(c))
}

func (h *Handler) createClass(w http.ResponseWriter, r *http.Request) {
	var req classRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	c, err := h.svc.CreateClass(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toClassResponse(c))
}

func (h *Handler) updateClass(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req classRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	c, err := h.svc.UpdateClass(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toClassResponse(c))
}

func (h *Handler) deleteClass(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteClass(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ------------------------------------------------------------- sections

func (h *Handler) listSections(w http.ResponseWriter, r *http.Request) {
	classID, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	// GetClass gives a proper 404 for unknown (or other schools') classes.
	c, err := h.svc.GetClass(r.Context(), classID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, sectionsResponse{Data: mapSlice(c.Sections, toSectionResponse)})
}

func (h *Handler) createSection(w http.ResponseWriter, r *http.Request) {
	classID, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req sectionRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.CreateSection(r.Context(), classID, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toSectionResponse(s))
}

func (h *Handler) getSection(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.GetSection(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toSectionResponse(s))
}

func (h *Handler) updateSection(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req sectionRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.UpdateSection(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toSectionResponse(s))
}

func (h *Handler) deleteSection(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteSection(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ------------------------------------------------------------- subjects

func (h *Handler) listSubjects(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListSubjects(r.Context(), r.URL.Query().Get("q"), p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toSubjectResponse), p, total))
}

func (h *Handler) getSubject(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.GetSubject(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toSubjectResponse(s))
}

func (h *Handler) createSubject(w http.ResponseWriter, r *http.Request) {
	var req subjectRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.CreateSubject(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toSubjectResponse(s))
}

func (h *Handler) updateSubject(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req subjectRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.UpdateSubject(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toSubjectResponse(s))
}

func (h *Handler) deleteSubject(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteSubject(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ------------------------------------------------------- class subjects

func (h *Handler) listClassSubjects(w http.ResponseWriter, r *http.Request) {
	classID, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := h.svc.ListClassSubjects(r.Context(), classID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toClassSubjectsResponse(list))
}

func (h *Handler) setClassSubjects(w http.ResponseWriter, r *http.Request) {
	classID, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req classSubjectsRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := h.svc.SetClassSubjects(r.Context(), classID, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toClassSubjectsResponse(list))
}
