package students

import (
	"context"
	"errors"
	"io"
	"path"
	"strings"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// MaxDocumentBytes is the largest document accepted (5 MiB).
const MaxDocumentBytes = 5 << 20

var documentKinds = map[string]bool{
	"birth_certificate": true, "photo": true, "transfer_certificate": true, "marksheet": true, "other": true,
}

// allowedDocTypes maps accepted content types to the file extension we store.
var allowedDocTypes = map[string]string{
	"application/pdf": ".pdf",
	"image/jpeg":      ".jpg",
	"image/png":       ".png",
}

// DocumentUpload describes one file being uploaded. ContentType must be
// detected from the file bytes by the caller, not trusted from the client.
type DocumentUpload struct {
	Kind        string
	FileName    string
	ContentType string
	Size        int64
	Body        io.Reader
}

// UploadDocument stores the file and records it. If the DB insert fails the
// stored file is removed again, so no orphan files are left behind.
func (s *service) UploadDocument(ctx context.Context, studentID uuid.UUID, up DocumentUpload) (Document, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Document{}, err
	}
	d := map[string]any{}
	if !documentKinds[up.Kind] {
		d["kind"] = "must be one of: birth_certificate photo transfer_certificate marksheet other"
	}
	ext, ok := allowedDocTypes[up.ContentType]
	if !ok {
		d["file"] = "must be a PDF, JPEG or PNG"
	}
	if up.Size <= 0 || up.Size > MaxDocumentBytes {
		d["file"] = "must be between 1 byte and 5 MB"
	}
	if len(d) > 0 {
		return Document{}, errInvalid(d)
	}
	if err := s.ensureStudent(ctx, s.repo.q, sid, studentID); err != nil {
		return Document{}, err
	}

	id, err := uuid.NewV7()
	if err != nil {
		return Document{}, err
	}
	key := path.Join("schools", sid.String(), "students", studentID.String(), id.String()+ext)
	// LimitReader guards against a body longer than the declared size.
	n, err := s.store.Put(ctx, key, io.LimitReader(up.Body, MaxDocumentBytes+1))
	if err != nil {
		return Document{}, wrap("store document", err)
	}
	if n > MaxDocumentBytes {
		_ = s.store.Delete(ctx, key)
		return Document{}, errInvalid(map[string]any{"file": "must be between 1 byte and 5 MB"})
	}

	var uploader *uuid.UUID
	if p := auth.FromContext(ctx); p != nil {
		uploader = &p.UserID
	}
	row, err := s.repo.q.CreateDocument(ctx, studentsdb.CreateDocumentParams{
		ID: id, SchoolID: sid, StudentID: studentID, Kind: up.Kind, FileName: cleanFileName(up.FileName, ext),
		ContentType: up.ContentType, SizeBytes: n, StorageKey: key, UploadedBy: uploader,
	})
	if err != nil {
		_ = s.store.Delete(ctx, key)
		return Document{}, wrap("record document", err)
	}
	return toDocument(row), nil
}

// OpenDocument returns the document's metadata and its content. The caller
// must close the reader.
func (s *service) OpenDocument(ctx context.Context, studentID, docID uuid.UUID) (Document, io.ReadCloser, error) {
	// GetStudent applies the section scope (404 for other sections' students).
	if _, err := s.GetStudent(ctx, studentID); err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return Document{}, nil, ErrDocumentNotFound
		}
		return Document{}, nil, err
	}
	doc, err := s.getDocument(ctx, studentID, docID)
	if err != nil {
		return Document{}, nil, err
	}
	rc, err := s.store.Open(ctx, doc.StorageKey)
	if errors.Is(err, storage.ErrNotFound) {
		return Document{}, nil, ErrDocumentNotFound
	}
	if err != nil {
		return Document{}, nil, wrap("open document", err)
	}
	return doc, rc, nil
}

// DeleteDocument soft-deletes the record and removes the file.
func (s *service) DeleteDocument(ctx context.Context, studentID, docID uuid.UUID) error {
	doc, err := s.getDocument(ctx, studentID, docID)
	if err != nil {
		return err
	}
	sid, _ := tenant.SchoolID(ctx)
	if err := s.repo.q.SoftDeleteDocument(ctx, studentsdb.SoftDeleteDocumentParams{ID: docID, SchoolID: sid}); err != nil {
		return wrap("delete document", err)
	}
	// The row is already gone for users; a leftover file is harmless.
	_ = s.store.Delete(ctx, doc.StorageKey)
	return nil
}

func (s *service) getDocument(ctx context.Context, studentID, docID uuid.UUID) (Document, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Document{}, err
	}
	row, err := s.repo.q.GetDocument(ctx, studentsdb.GetDocumentParams{ID: docID, StudentID: studentID, SchoolID: sid})
	if isNotFound(err) {
		return Document{}, ErrDocumentNotFound
	}
	if err != nil {
		return Document{}, wrap("get document", err)
	}
	return toDocument(row), nil
}

// cleanFileName keeps only the base name, drops odd characters and makes
// sure the extension matches the real content type.
func cleanFileName(name, ext string) string {
	name = path.Base(strings.ReplaceAll(name, "\\", "/"))
	name = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`"<>|:*?`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimSuffix(name, path.Ext(name))
	if name == "" || name == "." || name == "/" {
		name = "document"
	}
	if len(name) > 100 {
		name = name[:100]
	}
	return name + ext
}
