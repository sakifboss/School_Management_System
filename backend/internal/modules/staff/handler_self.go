package staff

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// maxPhotoUpload caps the whole multipart body of a photo upload.
const maxPhotoUpload = MaxPhotoBytes + 1<<20

func (h *Handler) updateMe(w http.ResponseWriter, r *http.Request) {
	var req contactBody
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.UpdateMyContact(r.Context(), req.input())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toProfileResponse(p))
}

// readPhoto reads the "file" part and sniffs its type from the bytes.
func readPhoto(w http.ResponseWriter, r *http.Request) (PhotoUpload, func(), error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxPhotoUpload)
	//nolint:gosec // G120 false positive: the body is capped by MaxBytesReader on the line above
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return PhotoUpload{}, nil, httpx.NewError(http.StatusRequestEntityTooLarge, httpx.CodeTooLarge, "the photo is too large (2 MB at most)")
		}
		return PhotoUpload{}, nil, httpx.NewError(http.StatusBadRequest, httpx.CodeBadRequest, "send the photo as multipart/form-data")
	}
	f, hdr, err := r.FormFile("file")
	if err != nil {
		return PhotoUpload{}, nil, errInvalid(map[string]any{"file": "is required"})
	}
	head := make([]byte, 512)
	n, _ := io.ReadFull(f, head)
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		_ = f.Close()
		return PhotoUpload{}, nil, fmt.Errorf("rewind upload: %w", err)
	}
	ct, _, _ := mime.ParseMediaType(http.DetectContentType(head[:n]))
	return PhotoUpload{ContentType: ct, Size: hdr.Size, Body: f}, func() { _ = f.Close() }, nil
}

func (h *Handler) setMyPhoto(w http.ResponseWriter, r *http.Request) {
	up, done, err := readPhoto(w, r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer done()
	s, err := h.svc.SetMyPhoto(r.Context(), up)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStaffResponse(s))
}

func (h *Handler) deleteMyPhoto(w http.ResponseWriter, r *http.Request) {
	s, err := h.svc.DeleteMyPhoto(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStaffResponse(s))
}

func (h *Handler) setPhoto(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	up, done, err := readPhoto(w, r)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer done()
	s, err := h.svc.SetPhoto(r.Context(), id, up)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStaffResponse(s))
}

func (h *Handler) deletePhoto(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	s, err := h.svc.DeletePhoto(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStaffResponse(s))
}

func (h *Handler) photo(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	ct, rc, err := h.svc.OpenPhoto(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()
	w.Header().Set("Content-Type", ct)
	// Private: photos need a login; the key changes on every upload.
	w.Header().Set("Cache-Control", "private, max-age=300")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = io.Copy(w, rc)
}
