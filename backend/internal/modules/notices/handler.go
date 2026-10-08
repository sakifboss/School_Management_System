package notices

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// maxUploadBytes bounds multipart request bodies (file + form fields).
const maxUploadBytes = MaxAttachmentBytes + 1<<20

// Handler maps HTTP to the notices service.
type Handler struct {
	svc Service
}

// NewHandler builds the notices HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the notices endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/notices", func(r chi.Router) {
			r.With(read).Get("/", h.list)
			r.With(write).Post("/", h.create)
			r.With(read).Get("/{id}", h.get)
			r.With(write).Put("/{id}", h.update)
			r.With(write).Delete("/{id}", h.remove)
			r.With(write).Post("/{id}/attachments", h.upload)
			r.With(read).Get("/{id}/attachments/{attachmentId}", h.download)
			r.With(write).Delete("/{id}/attachments/{attachmentId}", h.deleteAttachment)
		})
	})
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := ListFilter{State: q.Get("state"), Board: q.Get("view") == "board"}
	if v := q.Get("view"); v != "" && v != "board" && v != "all" {
		httpx.Error(w, r, errInvalid(map[string]any{"view": "must be board or all"}))
		return
	}
	p := httpx.ParsePage(r)
	list, total, err := h.svc.ListNotices(r.Context(), f, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := make([]NoticeResponse, len(list))
	for i, n := range list {
		out[i] = ToResponse(n)
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(out, p, total))
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	var req noticeRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	n, err := h.svc.CreateNotice(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, ToResponse(n))
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	n, err := h.svc.GetNotice(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToResponse(n))
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req noticeRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	n, err := h.svc.UpdateNotice(r.Context(), id, req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ToResponse(n))
}

func (h *Handler) remove(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteNotice(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ---- attachments

func (h *Handler) upload(w http.ResponseWriter, r *http.Request) {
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

	a, err := h.svc.AddAttachment(r.Context(), id, AttachmentUpload{FileName: header.Filename, ContentType: ct, Size: header.Size, Body: file})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toAttachmentResponse(a))
}

func (h *Handler) download(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	aid, err := httpx.PathUUID(r, "attachmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, rc, err := h.svc.OpenAttachment(r.Context(), id, aid)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()

	w.Header().Set("Content-Type", a.ContentType)
	w.Header().Set("Content-Length", strconv.FormatInt(a.SizeBytes, 10))
	// mime.FormatMediaType quotes and escapes the filename (also non-ASCII).
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": a.FileName}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = io.Copy(w, rc)
}

func (h *Handler) deleteAttachment(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	aid, err := httpx.PathUUID(r, "attachmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteAttachment(r.Context(), id, aid); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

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
