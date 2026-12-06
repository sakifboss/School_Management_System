package emergency_test

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

type env struct {
	pool *pgxpool.Pool
	svc  emergency.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	return &env{pool: pool, svc: emergency.NewService(pool)}
}

// as is a real user of the school (changes are audited) with these permissions.
func (e *env) as(t *testing.T, sid uuid.UUID, role string, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	uid := testutil.CreateUser(t, e.pool, sid, role)
	return pauth.WithPrincipal(testutil.SchoolCtx(sid), &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: []string{role}, Permissions: p})
}

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func names(list []emergency.Contact) []string {
	out := make([]string, len(list))
	for i, c := range list {
		out[i] = c.Name
	}
	return out
}

func TestEmergencyContacts(t *testing.T) {
	e := newEnv(t)
	sid := testutil.CreateSchool(t, e.pool, "em"+uuid.NewString()[:8])
	other := testutil.CreateSchool(t, e.pool, "em"+uuid.NewString()[:8])
	admin := e.as(t, sid, "school_admin", emergency.PermRead, emergency.PermWrite)
	otherAdmin := e.as(t, other, "school_admin", emergency.PermRead, emergency.PermWrite)

	t.Run("a new school: only the national numbers", func(t *testing.T) {
		l, err := e.svc.List(admin)
		require.NoError(t, err)
		assert.Empty(t, l.School)
		require.Len(t, l.National, 3)
		assert.Equal(t, "999", l.National[0].Phone)
	})

	var office, thana, hospital emergency.Contact
	t.Run("add: in the order added, audited", func(t *testing.T) {
		var err error
		office, err = e.svc.CreateContact(admin, emergency.Input{Name: "School office", NameBn: "স্কুল অফিস", Phone: "01711-000000", Category: "school"})
		require.NoError(t, err)
		thana, err = e.svc.CreateContact(admin, emergency.Input{Name: "Mirpur Model Thana", Phone: "02-9001234", Category: "police"})
		require.NoError(t, err)
		hospital, err = e.svc.CreateContact(admin, emergency.Input{Name: "Mirpur General Hospital", Phone: "02-9002345", Category: "hospital", Notes: "Emergency ward"})
		require.NoError(t, err)
		assert.Equal(t, 0, office.SortOrder)
		assert.Equal(t, 2, hospital.SortOrder)

		l, err := e.svc.List(admin)
		require.NoError(t, err)
		assert.Equal(t, []string{"School office", "Mirpur Model Thana", "Mirpur General Hospital"}, names(l.School))

		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_logs WHERE action = 'emergency_contact.create' AND school_id = $1`, sid).Scan(&n))
		assert.Equal(t, 3, n)
	})

	t.Run("bad input: field errors", func(t *testing.T) {
		_, err := e.svc.CreateContact(admin, emergency.Input{Name: "", Phone: "12", Category: "pizza"})
		require.Equal(t, httpx.CodeValidation, errCode(t, err))
		d := httpx.AsAppError(err).Details
		assert.Contains(t, d, "name")
		assert.Contains(t, d, "phone")
		assert.Contains(t, d, "category")
	})

	t.Run("edit and delete", func(t *testing.T) {
		c, err := e.svc.UpdateContact(admin, thana.ID, emergency.Input{Name: "Mirpur Model Thana (OC)", Phone: "01320-000000", Category: "police"})
		require.NoError(t, err)
		assert.Equal(t, "Mirpur Model Thana (OC)", c.Name)
		assert.Equal(t, 1, c.SortOrder, "editing keeps the place")

		require.NoError(t, e.svc.DeleteContact(admin, office.ID))
		assert.Equal(t, "contact_not_found", errCode(t, e.svc.DeleteContact(admin, office.ID)))
		_, err = e.svc.UpdateContact(admin, office.ID, emergency.Input{Name: "x", Phone: "999"})
		assert.Equal(t, "contact_not_found", errCode(t, err))

		l, err := e.svc.List(admin)
		require.NoError(t, err)
		assert.Equal(t, []string{"Mirpur Model Thana (OC)", "Mirpur General Hospital"}, names(l.School))
	})

	t.Run("reorder: every contact exactly once", func(t *testing.T) {
		list, err := e.svc.Reorder(admin, []uuid.UUID{hospital.ID, thana.ID})
		require.NoError(t, err)
		assert.Equal(t, []string{"Mirpur General Hospital", "Mirpur Model Thana (OC)"}, names(list))
		assert.Equal(t, 0, list[0].SortOrder)

		for _, ids := range [][]uuid.UUID{
			{hospital.ID},                       // one missing
			{hospital.ID, thana.ID, thana.ID},   // twice
			{hospital.ID, office.ID},            // a deleted one
			{hospital.ID, thana.ID, uuid.New()}, // unknown
		} {
			_, err := e.svc.Reorder(admin, ids)
			assert.Equal(t, httpx.CodeValidation, errCode(t, err))
		}
	})

	t.Run("schools don't see or change each other's contacts", func(t *testing.T) {
		l, err := e.svc.List(otherAdmin)
		require.NoError(t, err)
		assert.Empty(t, l.School)
		_, err = e.svc.UpdateContact(otherAdmin, thana.ID, emergency.Input{Name: "x", Phone: "999"})
		assert.Equal(t, "contact_not_found", errCode(t, err))
		assert.Equal(t, "contact_not_found", errCode(t, e.svc.DeleteContact(otherAdmin, thana.ID)))
		_, err = e.svc.Reorder(otherAdmin, []uuid.UUID{thana.ID})
		assert.Equal(t, httpx.CodeValidation, errCode(t, err))
	})

	t.Run("at most 50 per school", func(t *testing.T) {
		for i := 2; i < emergency.MaxContacts; i++ {
			_, err := e.svc.CreateContact(otherAdmin, emergency.Input{Name: "n", Phone: "999"})
			require.NoError(t, err)
		}
		_, err := e.svc.CreateContact(otherAdmin, emergency.Input{Name: "n", Phone: "999"})
		require.NoError(t, err) // 49th
		_, err = e.svc.CreateContact(otherAdmin, emergency.Input{Name: "n", Phone: "999"})
		require.NoError(t, err) // 50th
		_, err = e.svc.CreateContact(otherAdmin, emergency.Input{Name: "n", Phone: "999"})
		assert.Equal(t, "too_many_contacts", errCode(t, err))
	})
}
