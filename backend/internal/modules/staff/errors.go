package staff

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

var (
	ErrStaffNotFound      = httpx.NewError(http.StatusNotFound, "staff_not_found", "staff member not found")
	ErrAssignmentNotFound = httpx.NewError(http.StatusNotFound, "assignment_not_found", "assignment not found")
	ErrNotStaff           = httpx.NewError(http.StatusNotFound, "not_staff", "your account is not linked to a staff record")

	ErrHasAssignments = httpx.NewError(http.StatusConflict, "staff_has_assignments", "remove this person's teaching assignments and class-teacher roles first")
	ErrAccountExists  = httpx.NewError(http.StatusConflict, "account_exists", "this staff member already has a login")
	ErrUserLinked     = httpx.NewError(http.StatusConflict, "user_already_linked", "that login is already linked to another staff member")
	ErrCodeUsed       = httpx.NewError(http.StatusConflict, "duplicate", "this employee code is already used").
				WithDetails(map[string]any{"employee_code": "is already used"})
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}
