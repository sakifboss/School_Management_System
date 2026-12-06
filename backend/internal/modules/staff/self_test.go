package staff_test

import (
	"bytes"
	"context"
	"io"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// Tiny files whose first bytes make http.DetectContentType see an image.
var (
	pngBytes  = append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
	jpegBytes = append([]byte("\xff\xd8\xff\xe0"), bytes.Repeat([]byte{0}, 64)...)
)

func photo(ct string, b []byte) staff.PhotoUpload {
	return staff.PhotoUpload{ContentType: ct, Size: int64(len(b)), Body: bytes.NewReader(b)}
}

// teacherWithLogin creates a teacher with a login and returns it and a
// context for that login (no staff permission: plain self-service).
func (e *env) teacherWithLogin(t *testing.T, s school, code, name string) (staff.Staff, context.Context) {
	t.Helper()
	k := e.newStaff(t, s, code, name, staff.TypeTeacher)
	k, err := e.sf.CreateAccount(s.ctx, k.ID, staff.AccountInput{Email: strings.ToLower(code) + "-" + uuid.NewString()[:8] + "@school.test", Password: "Teacher@123"})
	require.NoError(t, err)
	return k, as(s, *k.UserID, "students:read")
}

func TestStaffSelfService(t *testing.T) {
	e := newEnv(t)

	t.Run("a teacher edits only their own contact fields, with an audit row", func(t *testing.T) {
		s := e.newSchool(t)
		k, me := e.teacherWithLogin(t, s, "T-1", "Karim")

		p, err := e.sf.UpdateMyContact(me, staff.ContactInput{Phone: " 01711000000 ", Address: "Mirpur, Dhaka", Qualification: "M.Sc. Mathematics"})
		require.NoError(t, err)
		assert.Equal(t, k.ID, p.ID)
		assert.Equal(t, "01711000000", p.Phone)
		assert.Equal(t, "Mirpur, Dhaka", p.Address)
		assert.Equal(t, "M.Sc. Mathematics", p.Qualification)
		assert.Equal(t, "Karim", p.FullName, "the name stays with the admin")
		assert.Equal(t, k.EmployeeCode, p.EmployeeCode)

		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_logs WHERE action = 'staff.self_update' AND entity_id = $1 AND actor_id = $2 AND school_id = $3`,
			k.ID, *k.UserID, s.id).Scan(&n))
		assert.Equal(t, 1, n)

		_, err = e.sf.UpdateMyContact(me, staff.ContactInput{Phone: strings.Repeat("1", 21)})
		assert.Equal(t, "validation_failed", errCode(t, err))
		assert.Contains(t, details(err), "phone")

		_, err = e.sf.UpdateMyContact(as(s, uuid.New()), staff.ContactInput{})
		assert.Equal(t, "not_staff", errCode(t, err))
	})

	t.Run("photos: own upload, replace and delete; who may see them", func(t *testing.T) {
		s := e.newSchool(t)
		k, me := e.teacherWithLogin(t, s, "T-1", "Karim")
		r, other := e.teacherWithLogin(t, s, "T-2", "Rahim")

		got, err := e.sf.SetMyPhoto(me, photo("image/png", pngBytes))
		require.NoError(t, err)
		require.NotNil(t, got.PhotoKey)
		first := *got.PhotoKey
		assert.Contains(t, first, "schools/"+s.id.String()+"/staff/"+k.ID.String()+"/")

		ct, rc, err := e.sf.OpenPhoto(me, k.ID)
		require.NoError(t, err)
		b, _ := io.ReadAll(rc)
		require.NoError(t, rc.Close())
		assert.Equal(t, "image/png", ct)
		assert.Equal(t, pngBytes, b)

		// Another teacher (no staff:read) can't see it; an admin can.
		_, _, err = e.sf.OpenPhoto(other, k.ID)
		assert.Equal(t, "staff_not_found", errCode(t, err))
		ct, rc, err = e.sf.OpenPhoto(as(s, uuid.New(), staff.PermRead), k.ID)
		require.NoError(t, err)
		_ = rc.Close()
		assert.Equal(t, "image/png", ct)

		// Replacing removes the old file.
		got, err = e.sf.SetMyPhoto(me, photo("image/jpeg", jpegBytes))
		require.NoError(t, err)
		assert.NotEqual(t, first, *got.PhotoKey)
		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(), `SELECT count(*) FROM stored_files WHERE key LIKE $1`,
			"schools/"+s.id.String()+"/staff/"+k.ID.String()+"/%").Scan(&n))
		assert.Equal(t, 1, n)

		got, err = e.sf.DeleteMyPhoto(me)
		require.NoError(t, err)
		assert.Nil(t, got.PhotoKey)
		_, _, err = e.sf.OpenPhoto(me, k.ID)
		assert.Equal(t, "photo_not_found", errCode(t, err))

		// An admin sets someone else's photo.
		got, err = e.sf.SetPhoto(s.ctx, r.ID, photo("image/png", pngBytes))
		require.NoError(t, err)
		assert.NotNil(t, got.PhotoKey)
		got, err = e.sf.DeletePhoto(s.ctx, r.ID)
		require.NoError(t, err)
		assert.Nil(t, got.PhotoKey)
	})

	t.Run("photo checks: type and size", func(t *testing.T) {
		s := e.newSchool(t)
		_, me := e.teacherWithLogin(t, s, "T-1", "Karim")
		_, err := e.sf.SetMyPhoto(me, photo("application/pdf", []byte("%PDF-1.4")))
		assert.Equal(t, "validation_failed", errCode(t, err))
		big := bytes.Repeat([]byte{0}, staff.MaxPhotoBytes+1)
		_, err = e.sf.SetMyPhoto(me, photo("image/png", big))
		assert.Equal(t, "validation_failed", errCode(t, err))
		// A body longer than the declared size is caught while storing.
		lie := staff.PhotoUpload{ContentType: "image/png", Size: 10, Body: bytes.NewReader(big)}
		_, err = e.sf.SetMyPhoto(me, lie)
		assert.Equal(t, "validation_failed", errCode(t, err))
	})
}

func TestStaffSelfServiceHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, staff.NewHandler(e.sf).Routes)
	s := e.newSchool(t)
	k, _ := e.teacherWithLogin(t, s, "T-1", "Karim")
	teacher := api.AsUser(s.id, *k.UserID, "students:read")
	admin := api.As(s.id, staff.PermRead, staff.PermWrite)
	reader := api.As(s.id, staff.PermRead)

	r := api.Do("PUT", "/api/v1/staff/me", teacher, map[string]any{"phone": "01811000000", "address": "Dhanmondi", "qualification": "B.Ed."})
	require.Equal(t, 200, r.Code, r.Body.String())
	assert.Equal(t, "01811000000", r.JSON()["phone"])
	assert.NotNil(t, r.JSON()["assignments"], "the full profile comes back")
	assert.Equal(t, false, r.JSON()["has_photo"])

	body, ct := testutil.Multipart(t, nil, "file", "me.png", pngBytes)
	r = api.DoRaw("PUT", "/api/v1/staff/me/photo", teacher, ct, body)
	require.Equal(t, 200, r.Code, r.Body.String())
	assert.Equal(t, true, r.JSON()["has_photo"])

	r = api.Do("GET", "/api/v1/staff/"+k.ID.String()+"/photo", teacher, nil)
	require.Equal(t, 200, r.Code)
	assert.Equal(t, "image/png", r.Header().Get("Content-Type"))
	assert.Equal(t, pngBytes, r.Body.Bytes())
	assert.Equal(t, 200, api.Do("GET", "/api/v1/staff/"+k.ID.String()+"/photo", reader, nil).Code)

	body, ct = testutil.Multipart(t, nil, "file", "cv.pdf", []byte("%PDF-1.4 hello"))
	r = api.DoRaw("PUT", "/api/v1/staff/me/photo", teacher, ct, body)
	assert.Equal(t, 422, r.Code)
	assert.Contains(t, r.ErrDetails(), "file")

	r = api.DoRaw("PUT", "/api/v1/staff/me/photo", teacher, "application/json", strings.NewReader("{}"))
	assert.Equal(t, 400, r.Code)

	// Admin-only routes for someone else's photo.
	body, ct = testutil.Multipart(t, nil, "file", "k.jpg", jpegBytes)
	assert.Equal(t, 403, api.DoRaw("PUT", "/api/v1/staff/"+k.ID.String()+"/photo", teacher, ct, body).Code)
	body, ct = testutil.Multipart(t, nil, "file", "k.jpg", jpegBytes)
	r = api.DoRaw("PUT", "/api/v1/staff/"+k.ID.String()+"/photo", admin, ct, body)
	require.Equal(t, 200, r.Code, r.Body.String())
	r = api.Do("GET", "/api/v1/staff/"+k.ID.String()+"/photo", admin, nil)
	assert.Equal(t, "image/jpeg", r.Header().Get("Content-Type"))

	r = api.Do("DELETE", "/api/v1/staff/me/photo", teacher, nil)
	require.Equal(t, 200, r.Code)
	assert.Equal(t, false, r.JSON()["has_photo"])
	r = api.Do("GET", "/api/v1/staff/"+k.ID.String()+"/photo", teacher, nil)
	assert.Equal(t, 404, r.Code)
	assert.Equal(t, "photo_not_found", r.ErrCode())
	assert.Equal(t, 404, api.Do("GET", "/api/v1/staff/"+uuid.NewString()+"/photo", admin, nil).Code)
}
