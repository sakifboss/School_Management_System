package notices_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestNoticesHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, notices.NewHandler(e.ns).Routes)
	s := e.newSchool(t)
	admin := api.AsRoles(s.id, testutil.CreateUser(t, e.pool, s.id, "Admin"), []string{"school_admin"}, notices.PermRead, notices.PermWrite, "sections:all")
	teacherID := uuid.New()
	e.scope[teacherID] = []uuid.UUID{s.sixA}
	teacher := api.AsRoles(s.id, teacherID, []string{"teacher"}, notices.PermRead)
	nobody := api.As(s.id)

	var noticeID, attID string

	t.Run("create and validate", func(t *testing.T) {
		body := map[string]any{"title": "Parents meeting", "body": "Saturday 10 am", "section_id": s.sixA, "audience_roles": []string{"teacher", "guardian"}}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/notices", teacher, body).Code)

		r := api.Do("POST", "/api/v1/notices", admin, map[string]any{"title": "", "audience_roles": []string{"boss"}, "class_id": "nope"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "title")
		assert.Contains(t, r.ErrDetails(), "class_id")

		r = api.Do("POST", "/api/v1/notices", admin, map[string]any{"title": "x", "audience_roles": []string{"boss"}})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "audience_roles")

		r = api.Do("POST", "/api/v1/notices", admin, map[string]any{"title": "x", "publish_at": "2026-03-20T09:00:00+06:00", "expires_at": "2026-03-19T09:00:00+06:00"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "expires_at")

		r = api.Do("POST", "/api/v1/notices", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		n := r.JSON()
		noticeID = n["id"].(string)
		assert.Equal(t, "Class 6", n["class_name"])
		assert.Equal(t, "A", n["section_name"])
		assert.Equal(t, "active", n["state"])
		assert.Equal(t, []any{"guardian", "teacher"}, n["audience_roles"])
		assert.Equal(t, []any{}, n["attachments"])

		r = api.Do("POST", "/api/v1/notices", admin, map[string]any{"title": "Eid holidays", "publish_at": "2026-04-01T00:00:00+06:00", "is_pinned": true})
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, "scheduled", r.JSON()["state"])
	})

	t.Run("list views", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", "/api/v1/notices", nobody, nil).Code)

		r := api.Do("GET", "/api/v1/notices", admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 2, "managers see scheduled notices too")
		assert.EqualValues(t, 2, r.JSON()["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/notices?state=scheduled", admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 1)

		r = api.Do("GET", "/api/v1/notices?view=board", admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Empty(t, r.JSON()["data"], "the admin's board: the only active notice is for teachers/guardians")

		r = api.Do("GET", "/api/v1/notices", teacher, nil)
		require.Equal(t, 200, r.Code)
		data := r.JSON()["data"].([]any)
		require.Len(t, data, 1)
		assert.Equal(t, "Parents meeting", data[0].(map[string]any)["title"])

		assert.Equal(t, 422, api.Do("GET", "/api/v1/notices?state=draft", admin, nil).Code)
		assert.Equal(t, 422, api.Do("GET", "/api/v1/notices?view=mine", admin, nil).Code)
	})

	t.Run("attachments", func(t *testing.T) {
		body, ct := testutil.Multipart(t, nil, "file", "routine.pdf", []byte("%PDF-1.4\n% routine\n"))
		assert.Equal(t, 403, api.DoRaw("POST", "/api/v1/notices/"+noticeID+"/attachments", teacher, ct, body).Code)

		body, ct = testutil.Multipart(t, nil, "file", "evil.pdf", []byte("MZ\x90\x00 not a pdf"))
		r := api.DoRaw("POST", "/api/v1/notices/"+noticeID+"/attachments", admin, ct, body)
		assert.Equal(t, 422, r.Code, "type is detected from the bytes")

		body, ct = testutil.Multipart(t, nil, "file", "routine.pdf", []byte("%PDF-1.4\n% routine\n"))
		r = api.DoRaw("POST", "/api/v1/notices/"+noticeID+"/attachments", admin, ct, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		attID = r.JSON()["id"].(string)
		assert.Equal(t, "routine.pdf", r.JSON()["file_name"])

		r = api.Do("GET", "/api/v1/notices/"+noticeID+"/attachments/"+attID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
		assert.Contains(t, r.Header().Get("Content-Disposition"), "routine.pdf")
		assert.Equal(t, "%PDF-1.4\n% routine\n", r.Body.String())

		r = api.Do("GET", "/api/v1/notices/"+noticeID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["attachments"], 1)

		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/notices/"+noticeID+"/attachments/"+attID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/notices/"+noticeID+"/attachments/"+attID, teacher, nil).Code)
	})

	t.Run("update and delete", func(t *testing.T) {
		r := api.Do("PUT", "/api/v1/notices/"+noticeID, admin, map[string]any{"title": "Parents meeting", "audience_roles": []string{"guardian"}})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Nil(t, r.JSON()["class_id"])

		r = api.Do("GET", "/api/v1/notices/"+noticeID, teacher, nil)
		assert.Equal(t, 404, r.Code, "no longer for teachers")
		assert.Equal(t, "notice_not_found", r.ErrCode())

		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/notices/"+noticeID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/notices/"+noticeID, admin, nil).Code)
	})
}
