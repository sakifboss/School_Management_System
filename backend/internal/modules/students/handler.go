package students

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// maxUploadBytes bounds multipart request bodies (file + form fields).
const maxUploadBytes = MaxDocumentBytes + 1<<20

// Handler maps HTTP to the students service.
type Handler struct {
	svc Service
}

// NewHandler builds the students HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// --------------------------------------------------------------- students

func (h *Handler) listStudents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := ListFilter{Status: q.Get("status"), Search: q.Get("q")}
	bad := map[string]any{}
	for name, dst := range map[string]**uuid.UUID{
		"academic_year_id": &f.AcademicYearID, "class_id": &f.ClassID, "section_id": &f.SectionID,
	} {
		if v := q.Get(name); v != "" {
			id, err := uuid.Parse(v)
			if err != nil {
				bad[name] = "must be a valid UUID"
				continue
			}
			*dst = &id
		}
	}
	if !statuses[f.Status] {
		bad["status"] = "must be one of: active transferred graduated dropped"
	}
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}

	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListStudents(r.Context(), f, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toListItemResponse), p, total))
}

func (h *Handler) admit(w http.ResponseWriter, r *http.Request) {
	var req admissionRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.Admit(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toProfileResponse(p))
}

func (h *Handler) getStudent(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.GetStudent(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toProfileResponse(p))
}

func (h *Handler) updateStudent(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req studentBody
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.UpdateStudent(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStudentResponse(s))
}

func (h *Handler) deleteStudent(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteStudent(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ------------------------------------------------------------- import

func (h *Handler) importStudents(w http.ResponseWriter, r *http.Request) {
	file, _, err := formFile(w, r, "file")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = file.Close() }()

	opts := ImportOptions{DryRun: r.URL.Query().Get("dry_run") == "true"}
	if v := r.FormValue("academic_year_id"); v != "" {
		id, err := uuid.Parse(v)
		if err != nil {
			httpx.Error(w, r, errInvalid(map[string]any{"academic_year_id": "must be a valid UUID"}))
			return
		}
		opts.AcademicYearID = &id
	}

	res, err := h.svc.ImportStudents(r.Context(), file, opts)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	// A real import with row errors wrote nothing: report it as 422 so
	// clients can't mistake it for success. Dry runs always return 200.
	if len(res.Errors) > 0 && !opts.DryRun {
		httpx.Error(w, r, httpx.NewError(http.StatusUnprocessableEntity, "import_failed",
			"the file has errors; nothing was imported").WithDetails(map[string]any{
			"total_rows": res.TotalRows, "valid_rows": res.ValidRows, "rows": res.Errors,
		}))
		return
	}
	httpx.JSON(w, http.StatusOK, toImportResultResponse(res))
}

// importTemplate downloads an empty CSV with the right headers and one example row.
func (h *Handler) importTemplate(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="student-import-template.csv"`)
	_, _ = io.WriteString(w, "\xEF\xBB\xBF"+strings.Join(ImportColumns(), ",")+"\n")
	_, _ = io.WriteString(w, "Rafiq Islam,male,Class 6,A,1,Jamal Islam,01711000000,,রফিক ইসলাম,2014-02-01,B+,Islam,,,,,father\n")
}

// ------------------------------------------------------------ guardians

func (h *Handler) listGuardians(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListGuardians(r.Context(), r.URL.Query().Get("q"), p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toGuardianResponse), p, total))
}

func (h *Handler) getGuardian(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	g, kids, err := h.svc.GetGuardian(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, guardianDetailResponse{
		guardianResponse: toGuardianResponse(g),
		Students: mapSlice(kids, func(s LinkedStudent) linkedStudentResponse {
			return linkedStudentResponse{ID: s.ID, StudentCode: s.StudentCode, FullName: s.FullName, FullNameBn: s.FullNameBn, Relation: s.Relation, IsPrimary: s.IsPrimary}
		}),
	})
}

func (h *Handler) updateGuardian(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req guardianBody
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	g, err := h.svc.UpdateGuardian(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toGuardianResponse(g))
}

func (h *Handler) linkGuardian(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req guardianLinkBody
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := h.svc.LinkGuardian(r.Context(), id, req.link())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, linkedGuardiansResponse{Data: mapSlice(list, toLinkedGuardianResponse)})
}

func (h *Handler) unlinkGuardian(w http.ResponseWriter, r *http.Request) {
	h.guardianAction(w, r, h.svc.UnlinkGuardian)
}

func (h *Handler) setPrimaryGuardian(w http.ResponseWriter, r *http.Request) {
	h.guardianAction(w, r, h.svc.SetPrimaryGuardian)
}

// guardianAction handles /students/{id}/guardians/{guardianId}... endpoints
// that take two IDs and return the student's guardian list. Passing the
// service method as a function value avoids repeating the same boilerplate.
func (h *Handler) guardianAction(w http.ResponseWriter, r *http.Request,
	fn func(ctx context.Context, studentID, guardianID uuid.UUID) ([]LinkedGuardian, error)) {
	sid, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	gid, err := httpx.PathUUID(r, "guardianId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := fn(r.Context(), sid, gid)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, linkedGuardiansResponse{Data: mapSlice(list, toLinkedGuardianResponse)})
}

// ---------------------------------------------------------- enrollments

func (h *Handler) getEnrollment(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	e, err := h.svc.GetEnrollment(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toEnrollmentResponse(e))
}

func (h *Handler) updateEnrollment(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req placementUpdateRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	e, err := h.svc.UpdatePlacement(r.Context(), id, uuid.MustParse(req.SectionID), req.Roll)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toEnrollmentResponse(e))
}

func (h *Handler) promote(w http.ResponseWriter, r *http.Request) {
	var req promotionRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	list, err := h.svc.Promote(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, enrollmentsResponse{Data: mapSlice(list, toEnrollmentResponse)})
}

// ------------------------------------------------------------ documents

func (h *Handler) uploadDocument(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	file, header, err := formFile(w, r, "file")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = file.Close() }()

	// Detect the type from the bytes; never trust the client's Content-Type.
	head := make([]byte, 512)
	n, _ := io.ReadFull(file, head)
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		httpx.Error(w, r, fmt.Errorf("rewind upload: %w", err))
		return
	}
	ct, _, _ := mime.ParseMediaType(http.DetectContentType(head[:n]))

	doc, err := h.svc.UploadDocument(r.Context(), id, DocumentUpload{
		Kind: r.FormValue("kind"), FileName: header.Filename, ContentType: ct, Size: header.Size, Body: file,
	})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toDocumentResponse(doc))
}

func (h *Handler) downloadDocument(w http.ResponseWriter, r *http.Request) {
	sid, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	did, err := httpx.PathUUID(r, "docId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	doc, rc, err := h.svc.OpenDocument(r.Context(), sid, did)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()

	w.Header().Set("Content-Type", doc.ContentType)
	w.Header().Set("Content-Length", strconv.FormatInt(doc.SizeBytes, 10))
	// mime.FormatMediaType quotes and escapes the filename (also non-ASCII).
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": doc.FileName}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = io.Copy(w, rc)
}

func (h *Handler) deleteDocument(w http.ResponseWriter, r *http.Request) {
	sid, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	did, err := httpx.PathUUID(r, "docId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteDocument(r.Context(), sid, did); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// formFile reads one uploaded file from a multipart/form-data request. The
// body is capped at maxUploadBytes so a huge upload can't exhaust memory or disk.
func formFile(w http.ResponseWriter, r *http.Request, field string) (multipart.File, *multipart.FileHeader, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes)
	//nolint:gosec // G120 false positive: the body is capped by MaxBytesReader on the line above
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return nil, nil, httpx.NewError(http.StatusRequestEntityTooLarge, httpx.CodeTooLarge, "the upload is too large")
		}
		return nil, nil, httpx.NewError(http.StatusBadRequest, httpx.CodeBadRequest, "send the file as multipart/form-data")
	}
	f, hdr, err := r.FormFile(field)
	if err != nil {
		return nil, nil, errInvalid(map[string]any{field: "is required"})
	}
	return f, hdr, nil
}
