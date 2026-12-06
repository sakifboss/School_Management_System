package notices_test

import (
	"context"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// Tests run "on" 15 March 2026, 11:00 in Dhaka.
var now = time.Date(2026, 3, 15, 11, 0, 0, 0, time.FixedZone("BDT", 6*3600))

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

var page = httpx.Page{Page: 1, PageSize: 50}

// fakeScope gives listed users exactly these sections; everyone else gets
// all sections (like sections:all).
type fakeScope map[uuid.UUID][]uuid.UUID

func (f fakeScope) AllowedSections(ctx context.Context) (bool, []uuid.UUID, error) {
	p := pauth.FromContext(ctx)
	if p == nil {
		return true, nil, nil
	}
	secs, ok := f[p.UserID]
	return !ok, secs, nil
}

type env struct {
	pool  *pgxpool.Pool
	ac    academics.Service
	ns    notices.Service
	scope fakeScope
	dir   string
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	dir := t.TempDir()
	store, err := storage.NewLocal(dir)
	require.NoError(t, err)
	e := &env{pool: pool, ac: academics.NewService(pool), scope: fakeScope{}, dir: dir}
	e.ns = notices.NewService(notices.Deps{Pool: pool, Academics: e.ac, Scope: e.scope, Store: store, Now: func() time.Time { return now }})
	return e
}

// school: Class 6 (A, B), Class 7 (A); an admin, an accountant, a teacher of 6A
// and a teacher of 7A.
type school struct {
	id                         uuid.UUID
	c6, c7, sixA, sixB, sevenA uuid.UUID
	admin, accountant, teach6A context.Context
	teach7A                    context.Context
}

// as acts as a new (real) user: notice changes are audited, and the audit
// log references users.
func (e *env) as(t *testing.T, sid uuid.UUID, roles []string, perms ...string) context.Context {
	slices.Sort(perms)
	uid := testutil.CreateUser(t, e.pool, sid, roles[0])
	return pauth.WithPrincipal(testutil.SchoolCtx(sid), &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: roles, Permissions: perms})
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "no"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	s := school{id: sid}
	mk := func(name string, level int, sections ...string) (uuid.UUID, []uuid.UUID) {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, n := range sections {
			sec, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: n})
			require.NoError(t, err)
			ids = append(ids, sec.ID)
		}
		return c.ID, ids
	}
	var secs []uuid.UUID
	s.c6, secs = mk("Class 6", 6, "A", "B")
	s.sixA, s.sixB = secs[0], secs[1]
	s.c7, secs = mk("Class 7", 7, "A")
	s.sevenA = secs[0]

	s.admin = e.as(t, sid, []string{"school_admin"}, notices.PermRead, notices.PermWrite, "sections:all")
	s.accountant = e.as(t, sid, []string{"accountant"}, notices.PermRead, "sections:all")
	s.teach6A = e.as(t, sid, []string{"teacher"}, notices.PermRead)
	e.scope[pauth.FromContext(s.teach6A).UserID] = []uuid.UUID{s.sixA}
	s.teach7A = e.as(t, sid, []string{"teacher"}, notices.PermRead)
	e.scope[pauth.FromContext(s.teach7A).UserID] = []uuid.UUID{s.sevenA}
	return s
}

func ptr[T any](v T) *T { return &v }

func titles(list []notices.Notice) []string {
	out := make([]string, len(list))
	for i, n := range list {
		out[i] = n.Title
	}
	slices.Sort(out)
	return out
}

func TestNotices(t *testing.T) {
	e := newEnv(t)

	t.Run("validation", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "  ", AudienceRoles: []string{"teacher", "boss"}})
		assert.Contains(t, details(err), "title")
		assert.Contains(t, details(err), "audience_roles")

		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "x", ExpiresAt: ptr(now.Add(-time.Hour))})
		assert.Contains(t, details(err), "expires_at", "expiry before publish (now)")

		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "x", ClassID: &s.c7, SectionID: &s.sixA})
		assert.Contains(t, details(err), "section_id", "section of another class")

		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "x", ClassID: ptr(uuid.New())})
		assert.Contains(t, details(err), "class_id")

		n, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{
			Title: "  Parents meeting ", Body: "Saturday 10 am", SectionID: &s.sixA, AudienceRoles: []string{"teacher", "teacher", "guardian"},
		})
		require.NoError(t, err)
		assert.Equal(t, "Parents meeting", n.Title)
		require.NotNil(t, n.ClassID, "class taken from the section")
		assert.Equal(t, s.c6, *n.ClassID)
		assert.Equal(t, "Class 6", n.ClassName)
		assert.Equal(t, "A", n.SectionName)
		assert.Equal(t, []string{"guardian", "teacher"}, n.AudienceRoles, "deduplicated and sorted")
		assert.Equal(t, notices.StateActive, n.State)
		assert.True(t, n.PublishAt.Equal(now), "publish_at defaults to now")
		assert.Empty(t, n.Attachments)

		// Update keeps publish_at when it is not given.
		n2, err := e.ns.UpdateNotice(s.admin, n.ID, notices.NoticeInput{Title: "Parents meeting (moved)", Pinned: true})
		require.NoError(t, err)
		assert.True(t, n2.PublishAt.Equal(now))
		assert.Nil(t, n2.ClassID, "targeting replaced: whole school now")
		assert.True(t, n2.Pinned)
		assert.Equal(t, "notice_not_found", errCode(t, func() error {
			_, err := e.ns.UpdateNotice(s.admin, uuid.New(), notices.NoticeInput{Title: "x"})
			return err
		}()))
	})

	t.Run("targeting and visibility", func(t *testing.T) {
		s := e.newSchool(t)
		mk := func(title string, in notices.NoticeInput) uuid.UUID {
			in.Title = title
			n, err := e.ns.CreateNotice(s.admin, in)
			require.NoError(t, err)
			return n.ID
		}
		mk("everyone", notices.NoticeInput{})
		mk("teachers", notices.NoticeInput{AudienceRoles: []string{"teacher"}})
		mk("accounts", notices.NoticeInput{AudienceRoles: []string{"accountant"}})
		mk("class 6", notices.NoticeInput{ClassID: &s.c6})
		mk("6A", notices.NoticeInput{SectionID: &s.sixA})
		sixB := mk("6B", notices.NoticeInput{SectionID: &s.sixB})
		mk("tomorrow", notices.NoticeInput{PublishAt: ptr(now.Add(24 * time.Hour))})
		mk("old", notices.NoticeInput{PublishAt: ptr(now.Add(-72 * time.Hour)), ExpiresAt: ptr(now.Add(-24 * time.Hour))})

		board := func(ctx context.Context, f notices.ListFilter) ([]string, int64) {
			list, total, err := e.ns.ListNotices(ctx, f, page)
			require.NoError(t, err)
			return titles(list), total
		}

		got, total := board(s.teach6A, notices.ListFilter{})
		assert.Equal(t, []string{"6A", "class 6", "everyone", "teachers"}, got)
		assert.Equal(t, int64(4), total)

		got, _ = board(s.teach7A, notices.ListFilter{State: notices.StateExpired})
		assert.Equal(t, []string{"everyone", "teachers"}, got, "non-managers can't list other states")

		got, _ = board(s.accountant, notices.ListFilter{})
		assert.Equal(t, []string{"6A", "6B", "accounts", "class 6", "everyone"}, got, "sections:all sees every class")

		got, total = board(s.admin, notices.ListFilter{})
		assert.Len(t, got, 8, "managers see everything")
		assert.Equal(t, int64(8), total)
		got, _ = board(s.admin, notices.ListFilter{State: notices.StateScheduled})
		assert.Equal(t, []string{"tomorrow"}, got)
		got, _ = board(s.admin, notices.ListFilter{State: notices.StateExpired})
		assert.Equal(t, []string{"old"}, got)
		got, _ = board(s.admin, notices.ListFilter{State: notices.StateActive})
		assert.Len(t, got, 6)
		got, _ = board(s.admin, notices.ListFilter{Board: true})
		assert.Equal(t, []string{"6A", "6B", "class 6", "everyone"}, got, "the admin's own board")

		_, _, err := e.ns.ListNotices(s.admin, notices.ListFilter{State: "draft"}, page)
		assert.Contains(t, details(err), "state")

		// Single notice: 404 when it isn't meant for the caller.
		assert.Equal(t, "notice_not_found", errCode(t, func() error { _, err := e.ns.GetNotice(s.teach6A, sixB); return err }()))
		n, err := e.ns.GetNotice(s.accountant, sixB)
		require.NoError(t, err)
		assert.Equal(t, "B", n.SectionName)

		// Other schools see nothing.
		other := e.newSchool(t)
		got, _ = board(other.admin, notices.ListFilter{})
		assert.Empty(t, got)
		assert.Equal(t, "notice_not_found", errCode(t, func() error { _, err := e.ns.GetNotice(other.admin, sixB); return err }()))
	})

	t.Run("pinned first, then newest", func(t *testing.T) {
		s := e.newSchool(t)
		for i, title := range []string{"oldest", "middle", "newest"} {
			_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: title, PublishAt: ptr(now.Add(time.Duration(i-3) * time.Hour)), Pinned: title == "oldest"})
			require.NoError(t, err)
		}
		list, _, err := e.ns.ListNotices(s.teach6A, notices.ListFilter{}, page)
		require.NoError(t, err)
		require.Len(t, list, 3)
		assert.Equal(t, []string{"oldest", "newest", "middle"}, []string{list[0].Title, list[1].Title, list[2].Title})
	})

	t.Run("attachments", func(t *testing.T) {
		s := e.newSchool(t)
		n, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "Exam routine", SectionID: &s.sixA})
		require.NoError(t, err)
		pdf := func(name string) notices.AttachmentUpload {
			body := "%PDF-1.4 routine"
			return notices.AttachmentUpload{FileName: name, ContentType: "application/pdf", Size: int64(len(body)), Body: strings.NewReader(body)}
		}

		_, err = e.ns.AddAttachment(s.admin, n.ID, notices.AttachmentUpload{FileName: "x.exe", ContentType: "application/x-msdownload", Size: 3, Body: strings.NewReader("abc")})
		assert.Contains(t, details(err), "file")
		_, err = e.ns.AddAttachment(s.admin, uuid.New(), pdf("a.pdf"))
		assert.Equal(t, "notice_not_found", errCode(t, err))

		a, err := e.ns.AddAttachment(s.admin, n.ID, pdf(`C:\docs\routine.pdf`))
		require.NoError(t, err)
		assert.Equal(t, "routine.pdf", a.FileName)
		for i := 1; i < notices.MaxAttachments; i++ {
			_, err = e.ns.AddAttachment(s.admin, n.ID, pdf("more.pdf"))
			require.NoError(t, err)
		}
		_, err = e.ns.AddAttachment(s.admin, n.ID, pdf("one-too-many.pdf"))
		assert.Equal(t, "too_many_attachments", errCode(t, err))

		got, err := e.ns.GetNotice(s.teach6A, n.ID)
		require.NoError(t, err)
		assert.Len(t, got.Attachments, notices.MaxAttachments)

		att, rc, err := e.ns.OpenAttachment(s.teach6A, n.ID, a.ID)
		require.NoError(t, err)
		b, _ := io.ReadAll(rc)
		require.NoError(t, rc.Close())
		assert.Equal(t, "%PDF-1.4 routine", string(b))
		assert.Equal(t, "application/pdf", att.ContentType)

		_, _, err = e.ns.OpenAttachment(s.teach7A, n.ID, a.ID)
		assert.Equal(t, "attachment_not_found", errCode(t, err), "notice not meant for 7A")

		require.NoError(t, e.ns.DeleteAttachment(s.admin, n.ID, a.ID))
		_, _, err = e.ns.OpenAttachment(s.teach6A, n.ID, a.ID)
		assert.Equal(t, "attachment_not_found", errCode(t, err))

		require.NoError(t, e.ns.DeleteNotice(s.admin, n.ID))
		assert.Equal(t, "notice_not_found", errCode(t, func() error { _, err := e.ns.GetNotice(s.admin, n.ID); return err }()))
		assert.Equal(t, "notice_not_found", errCode(t, e.ns.DeleteNotice(s.admin, n.ID)))
		var live int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM notice_attachments WHERE notice_id = $1 AND deleted_at IS NULL`, n.ID).Scan(&live))
		assert.Zero(t, live, "attachments deleted with the notice")
	})
}
