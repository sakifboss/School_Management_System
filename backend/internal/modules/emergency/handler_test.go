package emergency_test

import (
	"net/http"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/emergency"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestEmergencyHTTP(t *testing.T) {
	e := newEnv(t)
	sid := testutil.CreateSchool(t, e.pool, "eh"+uuid.NewString()[:8])
	api := testutil.NewAPI(t, func(r chi.Router, authn func(http.Handler) http.Handler) {
		emergency.NewHandler(e.svc).Routes(r, authn)
	})
	user := func(role string) uuid.UUID { return testutil.CreateUser(t, e.pool, sid, role) }
	admin := api.AsRoles(sid, user("school_admin"), []string{"school_admin"}, emergency.PermRead, emergency.PermWrite)
	parent := api.AsRoles(sid, user("guardian"), []string{"guardian"}, emergency.PermRead)
	nobody := api.AsRoles(sid, user("teacher"), []string{"teacher"})
	const base = "/api/v1/emergency-contacts"

	t.Run("everyone with emergency:read sees the list; only the office writes", func(t *testing.T) {
		assert.Equal(t, 401, api.Do("GET", base, "", nil).Code)
		assert.Equal(t, 403, api.Do("GET", base, nobody, nil).Code)
		r := api.Do("GET", base, parent, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Len(t, b["national"], 3)
		assert.Equal(t, "999", b["national"].([]any)[0].(map[string]any)["phone"])
		assert.Equal(t, []any{}, b["school"])

		body := map[string]any{"name": "School office", "phone": "01711-000000", "category": "school"}
		assert.Equal(t, 403, api.Do("POST", base, parent, body).Code)
		assert.Equal(t, 403, api.Do("PUT", base+"/order", parent, map[string]any{"ids": []string{}}).Code)
	})

	t.Run("add, edit, reorder, delete", func(t *testing.T) {
		r := api.Do("POST", base, admin, map[string]any{"name": "School office", "name_bn": "স্কুল অফিস", "phone": "01711-000000", "category": "school"})
		require.Equal(t, 201, r.Code, r.Body.String())
		office := r.JSON()
		assert.Equal(t, "স্কুল অফিস", office["name_bn"])
		assert.EqualValues(t, 0, office["sort_order"])
		r = api.Do("POST", base, admin, map[string]any{"name": "Thana", "phone": "02-9001234", "category": "police"})
		require.Equal(t, 201, r.Code)
		thana := r.JSON()

		r = api.Do("POST", base, admin, map[string]any{"name": "", "phone": "x"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "name")
		assert.Contains(t, r.ErrDetails(), "phone")

		r = api.Do("PUT", base+"/"+thana["id"].(string), admin, map[string]any{"name": "Mirpur Thana", "phone": "02-9001234", "category": "police", "notes": "OC desk"})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "OC desk", r.JSON()["notes"])

		r = api.Do("PUT", base+"/order", admin, map[string]any{"ids": []any{thana["id"], office["id"]}})
		require.Equal(t, 200, r.Code, r.Body.String())
		data := r.JSON()["data"].([]any)
		assert.Equal(t, "Mirpur Thana", data[0].(map[string]any)["name"])

		r = api.Do("GET", base, parent, nil)
		school := r.JSON()["school"].([]any)
		require.Len(t, school, 2)
		assert.Equal(t, "Mirpur Thana", school[0].(map[string]any)["name"], "the parent sees the office's order")

		assert.Equal(t, 204, api.Do("DELETE", base+"/"+office["id"].(string), admin, nil).Code)
		assert.Equal(t, "contact_not_found", api.Do("DELETE", base+"/"+office["id"].(string), admin, nil).ErrCode())
		assert.Len(t, api.Do("GET", base, parent, nil).JSON()["school"], 1)
	})
}
