package exams

import (
	"io"
	"mime"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the exams service.
type Handler struct {
	svc Service
}

// NewHandler builds the exams HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the exams, marks and results endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)
	marks := auth.RequirePermission(PermMarks)
	publish := auth.RequirePermission(PermPublish)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/exams", func(r chi.Router) {
			r.With(read).Get("/", h.list)
			r.With(write).Post("/", h.create)
			r.Route("/{id}", func(r chi.Router) {
				r.With(read).Get("/", h.get)
				r.With(write).Put("/", h.update)
				r.With(write).Delete("/", h.delete)
				r.With(write).Put("/subjects/{examSubjectId}", h.updateSubject)
				r.With(read).Get("/marks", h.marksGrid)
				r.With(marks).Put("/marks", h.saveMarks)
				r.With(publish).Post("/publish", h.publish)
				r.With(publish).Post("/unlock", h.unlock)
				r.With(read).Get("/results", h.sectionResults)
				r.With(read).Get("/results/{enrollmentId}", h.studentResult)
				r.With(read).Get("/results/{enrollmentId}/marksheet.pdf", h.marksheetPDF)
			})
		})
		r.With(read).Get("/student-results/{enrollmentId}", h.enrollmentResults)
	})
}

func queryUUID(r *http.Request, name string, required bool, bad map[string]any) *uuid.UUID {
	v := r.URL.Query().Get(name)
	if v == "" {
		if required {
			bad[name] = "is required"
		}
		return nil
	}
	id, err := uuid.Parse(v)
	if err != nil {
		bad[name] = "must be a valid UUID"
		return nil
	}
	return &id
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	bad := map[string]any{}
	year := queryUUID(r, "academic_year_id", false, bad)
	class := queryUUID(r, "class_id", false, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	list, err := h.svc.ListExams(r.Context(), year, class)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, listResponse[examResponse]{Data: mapSlice(list, toExamResponse)})
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req createExamRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	in := ExamInput{ClassID: uuid.MustParse(req.ClassID), Name: req.Name, StartDate: optDate(req.StartDate), EndDate: optDate(req.EndDate)}
	if req.AcademicYearID != nil {
		id := uuid.MustParse(*req.AcademicYearID)
		in.AcademicYearID = &id
	}
	ex, err := h.svc.CreateExam(r.Context(), in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toExamResponse(ex))
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	ex, err := h.svc.GetExam(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toExamResponse(ex))
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req updateExamRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	ex, err := h.svc.UpdateExam(r.Context(), id, ExamInput{Name: req.Name, StartDate: optDate(req.StartDate), EndDate: optDate(req.EndDate)})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toExamResponse(ex))
}

func (h *Handler) delete(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteExam(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *Handler) updateSubject(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	esID, err := httpx.PathUUID(r, "examSubjectId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req examSubjectRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	es, err := h.svc.UpdateExamSubject(r.Context(), id, esID, ExamSubjectInput{
		ExamDate:  optDate(req.ExamDate),
		CQ:        Scheme{req.CQFullMarks, req.CQPassMarks},
		MCQ:       Scheme{req.MCQFullMarks, req.MCQPassMarks},
		Practical: Scheme{req.PracticalFullMarks, req.PracticalPassMarks},
	})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toExamSubjectResponse(es))
}

func (h *Handler) marksGrid(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	bad := map[string]any{}
	es := queryUUID(r, "exam_subject_id", true, bad)
	sec := queryUUID(r, "section_id", true, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	g, err := h.svc.MarksGrid(r.Context(), id, *es, *sec)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toMarksGridResponse(g))
}

func (h *Handler) saveMarks(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req saveMarksRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	rows := make([]MarkInput, len(req.Rows))
	for i, row := range req.Rows {
		rows[i] = MarkInput{EnrollmentID: uuid.MustParse(row.EnrollmentID), CQ: row.CQ, MCQ: row.MCQ, Practical: row.Practical, IsAbsent: row.IsAbsent}
	}
	g, err := h.svc.SaveMarks(r.Context(), id, uuid.MustParse(req.ExamSubjectID), uuid.MustParse(req.SectionID), rows)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toMarksGridResponse(g))
}

func (h *Handler) publish(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req publishRequest
	if r.ContentLength != 0 { // the body is optional
		if err := httpx.Decode(w, r, &req); err != nil {
			httpx.Error(w, r, err)
			return
		}
	}
	sum, err := h.svc.Publish(r.Context(), id, req.AllowMissing)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, publishResponse{Exam: toExamResponse(sum.Exam), Students: sum.Students, Passed: sum.Passed, Failed: sum.Failed})
}

func (h *Handler) unlock(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req unlockRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	ex, err := h.svc.Unlock(r.Context(), id, req.Reason)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toExamResponse(ex))
}

func (h *Handler) sectionResults(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	bad := map[string]any{}
	sec := queryUUID(r, "section_id", true, bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	res, err := h.svc.SectionResults(r.Context(), id, *sec)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toSectionResultsResponse(res))
}

func (h *Handler) studentResult(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	enr, err := httpx.PathUUID(r, "enrollmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	ms, err := h.svc.StudentResult(r.Context(), id, enr)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toMarksheetResponse(ms))
}

func (h *Handler) marksheetPDF(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	enr, err := httpx.PathUUID(r, "enrollmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	name, body, err := h.svc.MarksheetPDF(r.Context(), id, enr)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = io.Copy(w, body)
}

func (h *Handler) enrollmentResults(w http.ResponseWriter, r *http.Request) {
	enr, err := httpx.PathUUID(r, "enrollmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := h.svc.EnrollmentResults(r.Context(), enr)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, listResponse[resultSummaryResponse]{Data: mapSlice(list, toResultSummaryResponse)})
}
