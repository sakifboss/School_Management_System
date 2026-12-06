package staff

import (
	"context"
	"errors"
	"io"
	"path"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff/staffdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Self-service (Teacher panel "My Profile"): a staff member changes their
// own contact details and photo. Employment fields (code, designation,
// type, status, dates, NID) stay with the admin (PUT /staff/{id}).

// MaxPhotoBytes is the largest staff photo accepted (2 MiB).
const MaxPhotoBytes = 2 << 20

// photoTypes maps accepted photo types (sniffed from the bytes) to the
// stored file's extension.
var photoTypes = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}

// photoContentType is the reverse of photoTypes, by the key's extension.
func photoContentType(key string) string {
	for ct, ext := range photoTypes {
		if strings.HasSuffix(key, ext) {
			return ct
		}
	}
	return "application/octet-stream"
}

var (
	errNoStore = httpx.NewError(503, "storage_unavailable", "file storage is not configured")
	errNoPhoto = httpx.NewError(404, "photo_not_found", "this staff member has no photo")
)

// ContactInput is what a staff member may change about themselves.
type ContactInput struct {
	Phone         string
	Address       string
	Qualification string
}

// PhotoUpload is one photo file. ContentType must be sniffed from the
// bytes by the caller, never taken from the client.
type PhotoUpload struct {
	ContentType string
	Size        int64
	Body        io.Reader
}

// Option configures the service.
type Option func(*service)

// WithStore gives the service a file store (staff photos).
func WithStore(st storage.Storage) Option { return func(s *service) { s.store = st } }

func validateContact(in ContactInput) error {
	d := map[string]any{}
	if len(strings.TrimSpace(in.Phone)) > 20 {
		d["phone"] = "must be at most 20 characters"
	}
	if len(in.Address) > 500 {
		d["address"] = "must be at most 500 characters"
	}
	if len(in.Qualification) > 300 {
		d["qualification"] = "must be at most 300 characters"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// UpdateMyContact saves the logged-in staff member's phone, address and
// qualification, with an audit row.
func (s *service) UpdateMyContact(ctx context.Context, in ContactInput) (Profile, error) {
	cur, err := s.currentStaff(ctx)
	if err != nil {
		return Profile{}, err
	}
	if err := validateContact(in); err != nil {
		return Profile{}, err
	}
	sid, _ := tenant.SchoolID(ctx)
	var r staffdb.Staff
	err = s.repo.inTxAudit(ctx, func(q *staffdb.Queries, tx pgx.Tx) error {
		var err error
		r, err = q.UpdateStaffContact(ctx, staffdb.UpdateStaffContactParams{
			ID: cur.ID, SchoolID: sid, Phone: strings.TrimSpace(in.Phone),
			Address: strings.TrimSpace(in.Address), Qualification: strings.TrimSpace(in.Qualification),
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "staff.self_update", Entity: "staff", EntityID: &cur.ID,
			Before: map[string]any{"full_name": cur.FullName, "phone": cur.Phone},
			After:  map[string]any{"full_name": r.FullName, "phone": r.Phone}})
	})
	if err != nil {
		return Profile{}, wrap("update my contact", err)
	}
	return s.profile(ctx, toStaff(r))
}

// SetMyPhoto / DeleteMyPhoto: the logged-in staff member's own photo.
func (s *service) SetMyPhoto(ctx context.Context, up PhotoUpload) (Staff, error) {
	cur, err := s.currentStaff(ctx)
	if err != nil {
		return Staff{}, err
	}
	return s.setPhoto(ctx, cur, up)
}

func (s *service) DeleteMyPhoto(ctx context.Context) (Staff, error) {
	cur, err := s.currentStaff(ctx)
	if err != nil {
		return Staff{}, err
	}
	return s.setPhotoKey(ctx, cur, nil)
}

// SetPhoto / DeletePhoto: an admin (staff:write) changes anyone's photo.
func (s *service) SetPhoto(ctx context.Context, staffID uuid.UUID, up PhotoUpload) (Staff, error) {
	cur, err := s.getStaff(ctx, staffID)
	if err != nil {
		return Staff{}, err
	}
	return s.setPhoto(ctx, cur, up)
}

func (s *service) DeletePhoto(ctx context.Context, staffID uuid.UUID) (Staff, error) {
	cur, err := s.getStaff(ctx, staffID)
	if err != nil {
		return Staff{}, err
	}
	return s.setPhotoKey(ctx, cur, nil)
}

func (s *service) setPhoto(ctx context.Context, cur Staff, up PhotoUpload) (Staff, error) {
	if s.store == nil {
		return Staff{}, errNoStore
	}
	ext, ok := photoTypes[up.ContentType]
	if !ok {
		return Staff{}, errInvalid(map[string]any{"file": "must be a JPEG, PNG or WebP image"})
	}
	if up.Size <= 0 || up.Size > MaxPhotoBytes {
		return Staff{}, errInvalid(map[string]any{"file": "must be between 1 byte and 2 MB"})
	}
	sid, _ := tenant.SchoolID(ctx)
	id, err := uuid.NewV7()
	if err != nil {
		return Staff{}, err
	}
	// A new key per upload, so browsers never show a cached old photo.
	key := path.Join("schools", sid.String(), "staff", cur.ID.String(), "photo-"+id.String()+ext)
	n, err := s.store.Put(ctx, key, io.LimitReader(up.Body, MaxPhotoBytes+1))
	if err != nil {
		return Staff{}, wrap("store photo", err)
	}
	if n > MaxPhotoBytes {
		_ = s.store.Delete(ctx, key)
		return Staff{}, errInvalid(map[string]any{"file": "must be between 1 byte and 2 MB"})
	}
	out, err := s.setPhotoKey(ctx, cur, &key)
	if err != nil {
		_ = s.store.Delete(ctx, key)
	}
	return out, err
}

// setPhotoKey records the new key (nil = no photo), then removes the old file.
func (s *service) setPhotoKey(ctx context.Context, cur Staff, key *string) (Staff, error) {
	sid, _ := tenant.SchoolID(ctx)
	r, err := s.repo.q.SetStaffPhoto(ctx, staffdb.SetStaffPhotoParams{ID: cur.ID, SchoolID: sid, PhotoKey: key})
	if isNotFound(err) {
		return Staff{}, ErrStaffNotFound
	}
	if err != nil {
		return Staff{}, wrap("set photo", err)
	}
	if cur.PhotoKey != nil && s.store != nil {
		_ = s.store.Delete(ctx, *cur.PhotoKey) // an orphan file is harmless; the row is what counts
	}
	return toStaff(r), nil
}

// OpenPhoto returns a staff photo. Users with staff:read see anyone's;
// everyone else only their own.
func (s *service) OpenPhoto(ctx context.Context, staffID uuid.UUID) (string, io.ReadCloser, error) {
	if s.store == nil {
		return "", nil, errNoStore
	}
	if p := auth.FromContext(ctx); p != nil && !p.Has(PermRead) {
		me, err := s.currentStaff(ctx)
		if err != nil || me.ID != staffID {
			return "", nil, ErrStaffNotFound // don't reveal who exists
		}
	}
	st, err := s.getStaff(ctx, staffID)
	if err != nil {
		return "", nil, err
	}
	if st.PhotoKey == nil {
		return "", nil, errNoPhoto
	}
	rc, err := s.store.Open(ctx, *st.PhotoKey)
	if errors.Is(err, storage.ErrNotFound) {
		return "", nil, errNoPhoto
	}
	if err != nil {
		return "", nil, wrap("open photo", err)
	}
	return photoContentType(*st.PhotoKey), rc, nil
}
