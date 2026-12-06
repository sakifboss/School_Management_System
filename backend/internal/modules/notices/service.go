package notices

import (
	"context"
	"errors"
	"io"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices/noticesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the notices module's public API.
type Service interface {
	CreateNotice(ctx context.Context, in NoticeInput) (Notice, error)
	UpdateNotice(ctx context.Context, id uuid.UUID, in NoticeInput) (Notice, error)
	DeleteNotice(ctx context.Context, id uuid.UUID) error
	// GetNotice returns a notice the caller may see (managers: any).
	GetNotice(ctx context.Context, id uuid.UUID) (Notice, error)
	ListNotices(ctx context.Context, f ListFilter, p httpx.Page) ([]Notice, int64, error)

	AddAttachment(ctx context.Context, noticeID uuid.UUID, up AttachmentUpload) (Attachment, error)
	// OpenAttachment returns the file; the caller must close the reader.
	OpenAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (Attachment, io.ReadCloser, error)
	DeleteAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) error
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	scope     SectionScope
	store     storage.Storage
	now       func() time.Time
}

// Deps groups the service's collaborators.
type Deps struct {
	Pool      *pgxpool.Pool
	Academics Academics
	Scope     SectionScope
	Store     storage.Storage
	Now       func() time.Time
}

// NewService builds the notices service.
func NewService(d Deps) Service {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	return &service{
		repo: &repository{pool: d.Pool, q: noticesdb.New(d.Pool)}, academics: d.Academics, scope: d.Scope, store: d.Store, now: now,
	}
}

// ---------------------------------------------------------------- notices

func (s *service) CreateNotice(ctx context.Context, in NoticeInput) (Notice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Notice{}, err
	}
	now := s.now()
	if in.PublishAt == nil {
		in.PublishAt = &now
	}
	if err := s.validate(ctx, &in); err != nil {
		return Notice{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Notice{}, err
	}
	var creator *uuid.UUID
	if p := auth.FromContext(ctx); p != nil && p.UserID != uuid.Nil { // uuid.Nil = system (seed)
		creator = &p.UserID
	}
	var row noticesdb.Notice
	// The notice and its audit row (Recent activities) commit together.
	err = pgx.BeginFunc(ctx, s.repo.pool, func(tx pgx.Tx) error {
		var err error
		row, err = s.repo.q.WithTx(tx).CreateNotice(ctx, noticesdb.CreateNoticeParams{
			ID: id, SchoolID: sid, Title: in.Title, Body: in.Body, AudienceRoles: in.AudienceRoles,
			ClassID: in.ClassID, SectionID: in.SectionID, PublishAt: *in.PublishAt, ExpiresAt: in.ExpiresAt,
			IsPinned: in.Pinned, CreatedBy: creator,
		})
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "notice.create", Entity: "notice", EntityID: &id,
			After: map[string]any{"title": row.Title}})
	})
	if err != nil {
		return Notice{}, wrap("create notice", err)
	}
	return s.describe(ctx, row, nil)
}

func (s *service) UpdateNotice(ctx context.Context, id uuid.UUID, in NoticeInput) (Notice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Notice{}, err
	}
	old, err := s.repo.q.GetNotice(ctx, noticesdb.GetNoticeParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Notice{}, ErrNoticeNotFound
	}
	if err != nil {
		return Notice{}, wrap("get notice", err)
	}
	if in.PublishAt == nil {
		in.PublishAt = &old.PublishAt
	}
	if err := s.validate(ctx, &in); err != nil {
		return Notice{}, err
	}
	row, err := s.repo.q.UpdateNotice(ctx, noticesdb.UpdateNoticeParams{
		ID: id, SchoolID: sid, Title: in.Title, Body: in.Body, AudienceRoles: in.AudienceRoles,
		ClassID: in.ClassID, SectionID: in.SectionID, PublishAt: *in.PublishAt, ExpiresAt: in.ExpiresAt, IsPinned: in.Pinned,
	})
	if isNotFound(err) {
		return Notice{}, ErrNoticeNotFound
	}
	if err != nil {
		return Notice{}, wrap("update notice", err)
	}
	atts, err := s.attachments(ctx, sid, []uuid.UUID{id})
	if err != nil {
		return Notice{}, err
	}
	return s.describe(ctx, row, atts[id])
}

// DeleteNotice soft-deletes the notice and its attachments in one
// transaction, then removes the files (best effort: a leftover file is
// harmless, a dangling DB row would not be).
func (s *service) DeleteNotice(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	old, err := s.repo.q.GetNotice(ctx, noticesdb.GetNoticeParams{ID: id, SchoolID: sid})
	if err != nil {
		if isNotFound(err) {
			return ErrNoticeNotFound
		}
		return wrap("get notice", err)
	}
	atts, err := s.attachments(ctx, sid, []uuid.UUID{id})
	if err != nil {
		return err
	}
	err = pgx.BeginFunc(ctx, s.repo.pool, func(tx pgx.Tx) error {
		q := s.repo.q.WithTx(tx)
		if err := q.SoftDeleteNoticeAttachments(ctx, noticesdb.SoftDeleteNoticeAttachmentsParams{NoticeID: id, SchoolID: sid}); err != nil {
			return err
		}
		if err := q.SoftDeleteNotice(ctx, noticesdb.SoftDeleteNoticeParams{ID: id, SchoolID: sid}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "notice.delete", Entity: "notice", EntityID: &id,
			Before: map[string]any{"title": old.Title}})
	})
	if err != nil {
		return wrap("delete notice", err)
	}
	for _, a := range atts[id] {
		_ = s.store.Delete(ctx, a.StorageKey)
	}
	return nil
}

func (s *service) GetNotice(ctx context.Context, id uuid.UUID) (Notice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Notice{}, err
	}
	row, err := s.repo.q.GetNotice(ctx, noticesdb.GetNoticeParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Notice{}, ErrNoticeNotFound
	}
	if err != nil {
		return Notice{}, wrap("get notice", err)
	}
	if !isManager(ctx) {
		ok, err := s.canSee(ctx, row)
		if err != nil {
			return Notice{}, err
		}
		if !ok {
			// 404, not 403: don't reveal notices meant for others.
			return Notice{}, ErrNoticeNotFound
		}
	}
	atts, err := s.attachments(ctx, sid, []uuid.UUID{id})
	if err != nil {
		return Notice{}, err
	}
	return s.describe(ctx, row, atts[id])
}

func (s *service) ListNotices(ctx context.Context, f ListFilter, p httpx.Page) ([]Notice, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	switch f.State {
	case "", StateScheduled, StateActive, StateExpired:
	default:
		return nil, 0, errInvalid(map[string]any{"state": "must be one of: scheduled active expired"})
	}
	now := s.now()
	var rows []noticesdb.Notice
	var total int64
	if isManager(ctx) && !f.Board {
		rows, err = s.repo.q.ListAllNotices(ctx, noticesdb.ListAllNoticesParams{SchoolID: sid, State: f.State, Now: now, Lim: p.Limit(), Off: p.Offset()})
		if err == nil {
			total, err = s.repo.q.CountAllNotices(ctx, noticesdb.CountAllNoticesParams{SchoolID: sid, State: f.State, Now: now})
		}
	} else {
		v, verr := s.viewer(ctx)
		if verr != nil {
			return nil, 0, verr
		}
		rows, err = s.repo.q.ListVisibleNotices(ctx, noticesdb.ListVisibleNoticesParams{
			SchoolID: sid, Now: now, Roles: v.roles, AllSections: v.all, ClassIds: v.classes, SectionIds: v.sections,
			Lim: p.Limit(), Off: p.Offset(),
		})
		if err == nil {
			total, err = s.repo.q.CountVisibleNotices(ctx, noticesdb.CountVisibleNoticesParams{
				SchoolID: sid, Now: now, Roles: v.roles, AllSections: v.all, ClassIds: v.classes, SectionIds: v.sections,
			})
		}
	}
	if err != nil {
		return nil, 0, wrap("list notices", err)
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	atts, err := s.attachments(ctx, sid, ids)
	if err != nil {
		return nil, 0, err
	}
	out := make([]Notice, len(rows))
	names := map[uuid.UUID]string{} // class/section names, looked up once per list
	for i, r := range rows {
		if out[i], err = s.describeCached(ctx, r, atts[r.ID], names); err != nil {
			return nil, 0, err
		}
	}
	return out, total, nil
}

// ---------------------------------------------------------------- viewer

func isManager(ctx context.Context) bool {
	p := auth.FromContext(ctx)
	return p != nil && p.Has(PermWrite)
}

type viewer struct {
	roles    []string
	all      bool
	sections []uuid.UUID
	classes  []uuid.UUID
}

// viewer works out who is looking: their roles, and the sections (and the
// classes of those sections) they work with.
func (s *service) viewer(ctx context.Context) (viewer, error) {
	v := viewer{roles: []string{}, sections: []uuid.UUID{}, classes: []uuid.UUID{}}
	if p := auth.FromContext(ctx); p != nil {
		v.roles = append(v.roles, p.Roles...)
	}
	all, secs, err := s.scope.AllowedSections(ctx)
	if err != nil {
		return viewer{}, err
	}
	v.all = all
	if all {
		return v, nil
	}
	v.sections = append(v.sections, secs...)
	for _, id := range secs {
		sec, err := s.academics.GetSection(ctx, id)
		if err != nil {
			if httpx.AsAppError(err).Status == 404 {
				continue // section deleted since the assignment
			}
			return viewer{}, err
		}
		if !slices.Contains(v.classes, sec.ClassID) {
			v.classes = append(v.classes, sec.ClassID)
		}
	}
	return v, nil
}

// canSee is the Go mirror of ListVisibleNotices' WHERE clause, for one row.
func (s *service) canSee(ctx context.Context, n noticesdb.Notice) (bool, error) {
	now := s.now()
	if stateAt(n.PublishAt, n.ExpiresAt, now) != StateActive {
		return false, nil
	}
	v, err := s.viewer(ctx)
	if err != nil {
		return false, err
	}
	if len(n.AudienceRoles) > 0 && !slices.ContainsFunc(n.AudienceRoles, func(r string) bool { return slices.Contains(v.roles, r) }) {
		return false, nil
	}
	switch {
	case n.ClassID == nil || v.all:
		return true, nil
	case n.SectionID != nil:
		return slices.Contains(v.sections, *n.SectionID), nil
	default:
		return slices.Contains(v.classes, *n.ClassID), nil
	}
}

// ---------------------------------------------------------------- validation

func (s *service) validate(ctx context.Context, in *NoticeInput) error {
	d := map[string]any{}
	in.Title = strings.TrimSpace(in.Title)
	in.Body = strings.TrimSpace(in.Body)
	if in.Title == "" || len([]rune(in.Title)) > 200 {
		d["title"] = "is required (at most 200 characters)"
	}
	if len([]rune(in.Body)) > 10000 {
		d["body"] = "must be at most 10000 characters"
	}
	roles := []string{} // never nil: the column is NOT NULL
	for _, r := range in.AudienceRoles {
		if !slices.Contains(AudienceRoles, r) {
			d["audience_roles"] = "each must be one of: " + strings.Join(AudienceRoles, " ")
			break
		}
		if !slices.Contains(roles, r) {
			roles = append(roles, r)
		}
	}
	slices.Sort(roles)
	in.AudienceRoles = roles
	if in.ExpiresAt != nil && !in.ExpiresAt.After(*in.PublishAt) {
		d["expires_at"] = "must be after publish_at"
	}

	// A section implies its class; a class given with it must match.
	if in.SectionID != nil {
		sec, err := s.academics.GetSection(ctx, *in.SectionID)
		switch {
		case err != nil && httpx.AsAppError(err).Status == 404:
			d["section_id"] = "section not found"
		case err != nil:
			return err
		case in.ClassID != nil && *in.ClassID != sec.ClassID:
			d["section_id"] = "does not belong to class_id"
		default:
			in.ClassID = &sec.ClassID
		}
	} else if in.ClassID != nil {
		if _, err := s.academics.GetClass(ctx, *in.ClassID); err != nil {
			if httpx.AsAppError(err).Status != 404 {
				return err
			}
			d["class_id"] = "class not found"
		}
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// ---------------------------------------------------------------- mapping

func (s *service) describe(ctx context.Context, r noticesdb.Notice, atts []Attachment) (Notice, error) {
	return s.describeCached(ctx, r, atts, map[uuid.UUID]string{})
}

// describeCached maps a row and fills class/section names, caching lookups
// in names (keyed by class or section id).
func (s *service) describeCached(ctx context.Context, r noticesdb.Notice, atts []Attachment, names map[uuid.UUID]string) (Notice, error) {
	if atts == nil {
		atts = []Attachment{}
	}
	n := Notice{
		ID: r.ID, Title: r.Title, Body: r.Body, AudienceRoles: r.AudienceRoles, ClassID: r.ClassID, SectionID: r.SectionID,
		PublishAt: r.PublishAt, ExpiresAt: r.ExpiresAt, Pinned: r.IsPinned, State: stateAt(r.PublishAt, r.ExpiresAt, s.now()),
		CreatedBy: r.CreatedBy, Attachments: atts, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
	if n.AudienceRoles == nil {
		n.AudienceRoles = []string{}
	}
	lookup := func(id uuid.UUID, get func() (string, error)) (string, error) {
		if v, ok := names[id]; ok {
			return v, nil
		}
		v, err := get()
		if err != nil && httpx.AsAppError(err).Status == 404 {
			v, err = "", nil // deleted since; show the notice anyway
		}
		if err != nil {
			return "", err
		}
		names[id] = v
		return v, nil
	}
	var err error
	if r.ClassID != nil {
		n.ClassName, err = lookup(*r.ClassID, func() (string, error) {
			c, err := s.academics.GetClass(ctx, *r.ClassID)
			return c.Name, err
		})
		if err != nil {
			return Notice{}, err
		}
	}
	if r.SectionID != nil {
		n.SectionName, err = lookup(*r.SectionID, func() (string, error) {
			sec, err := s.academics.GetSection(ctx, *r.SectionID)
			return sec.Name, err
		})
		if err != nil {
			return Notice{}, err
		}
	}
	return n, nil
}

func (s *service) attachments(ctx context.Context, sid uuid.UUID, noticeIDs []uuid.UUID) (map[uuid.UUID][]Attachment, error) {
	out := map[uuid.UUID][]Attachment{}
	if len(noticeIDs) == 0 {
		return out, nil
	}
	rows, err := s.repo.q.ListAttachments(ctx, noticesdb.ListAttachmentsParams{NoticeIds: noticeIDs, SchoolID: sid})
	if err != nil {
		return nil, wrap("list attachments", err)
	}
	for _, r := range rows {
		out[r.NoticeID] = append(out[r.NoticeID], toAttachment(r))
	}
	return out, nil
}

func toAttachment(r noticesdb.NoticeAttachment) Attachment {
	return Attachment{
		ID: r.ID, NoticeID: r.NoticeID, FileName: r.FileName, ContentType: r.ContentType, SizeBytes: r.SizeBytes,
		StorageKey: r.StorageKey, CreatedAt: r.CreatedAt,
	}
}

// ---------------------------------------------------------------- attachments

// allowedTypes maps accepted content types to the file extension we store.
var allowedTypes = map[string]string{
	"application/pdf": ".pdf",
	"image/jpeg":      ".jpg",
	"image/png":       ".png",
}

// AddAttachment stores the file and records it. If the DB insert fails the
// stored file is removed again, so no orphan files are left behind.
func (s *service) AddAttachment(ctx context.Context, noticeID uuid.UUID, up AttachmentUpload) (Attachment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Attachment{}, err
	}
	ext, ok := allowedTypes[up.ContentType]
	if !ok {
		return Attachment{}, errInvalid(map[string]any{"file": "must be a PDF, JPEG or PNG"})
	}
	if up.Size <= 0 || up.Size > MaxAttachmentBytes {
		return Attachment{}, errInvalid(map[string]any{"file": "must be between 1 byte and 5 MB"})
	}
	if _, err := s.repo.q.GetNotice(ctx, noticesdb.GetNoticeParams{ID: noticeID, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return Attachment{}, ErrNoticeNotFound
		}
		return Attachment{}, wrap("get notice", err)
	}
	n, err := s.repo.q.CountAttachments(ctx, noticesdb.CountAttachmentsParams{NoticeID: noticeID, SchoolID: sid})
	if err != nil {
		return Attachment{}, wrap("count attachments", err)
	}
	if n >= MaxAttachments {
		return Attachment{}, ErrTooManyAttachments
	}

	id, err := uuid.NewV7()
	if err != nil {
		return Attachment{}, err
	}
	key := path.Join("schools", sid.String(), "notices", noticeID.String(), id.String()+ext)
	// LimitReader guards against a body longer than the declared size.
	size, err := s.store.Put(ctx, key, io.LimitReader(up.Body, MaxAttachmentBytes+1))
	if err != nil {
		return Attachment{}, wrap("store attachment", err)
	}
	if size > MaxAttachmentBytes {
		_ = s.store.Delete(ctx, key)
		return Attachment{}, errInvalid(map[string]any{"file": "must be between 1 byte and 5 MB"})
	}
	var uploader *uuid.UUID
	if p := auth.FromContext(ctx); p != nil {
		uploader = &p.UserID
	}
	row, err := s.repo.q.CreateAttachment(ctx, noticesdb.CreateAttachmentParams{
		ID: id, SchoolID: sid, NoticeID: noticeID, FileName: cleanFileName(up.FileName, ext), ContentType: up.ContentType,
		SizeBytes: size, StorageKey: key, UploadedBy: uploader,
	})
	if err != nil {
		_ = s.store.Delete(ctx, key)
		return Attachment{}, wrap("record attachment", err)
	}
	return toAttachment(row), nil
}

func (s *service) OpenAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (Attachment, io.ReadCloser, error) {
	// GetNotice applies the visibility rules (404 for notices not meant for the caller).
	if _, err := s.GetNotice(ctx, noticeID); err != nil {
		if errors.Is(err, ErrNoticeNotFound) {
			return Attachment{}, nil, ErrAttachmentNotFound
		}
		return Attachment{}, nil, err
	}
	a, err := s.getAttachment(ctx, noticeID, attachmentID)
	if err != nil {
		return Attachment{}, nil, err
	}
	rc, err := s.store.Open(ctx, a.StorageKey)
	if errors.Is(err, storage.ErrNotFound) {
		return Attachment{}, nil, ErrAttachmentNotFound
	}
	if err != nil {
		return Attachment{}, nil, wrap("open attachment", err)
	}
	return a, rc, nil
}

func (s *service) DeleteAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	a, err := s.getAttachment(ctx, noticeID, attachmentID)
	if err != nil {
		return err
	}
	if err := s.repo.q.SoftDeleteAttachment(ctx, noticesdb.SoftDeleteAttachmentParams{ID: a.ID, SchoolID: sid}); err != nil {
		return wrap("delete attachment", err)
	}
	_ = s.store.Delete(ctx, a.StorageKey)
	return nil
}

func (s *service) getAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (Attachment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Attachment{}, err
	}
	r, err := s.repo.q.GetAttachment(ctx, noticesdb.GetAttachmentParams{ID: attachmentID, NoticeID: noticeID, SchoolID: sid})
	if isNotFound(err) {
		return Attachment{}, ErrAttachmentNotFound
	}
	if err != nil {
		return Attachment{}, wrap("get attachment", err)
	}
	return toAttachment(r), nil
}

// cleanFileName keeps a safe display name: no directories or control/special
// characters, at most 100 characters, with the extension we stored.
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
		name = "attachment"
	}
	if r := []rune(name); len(r) > 100 {
		name = string(r[:100])
	}
	return name + ext
}
