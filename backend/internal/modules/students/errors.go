package students

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

var (
	ErrStudentNotFound    = httpx.NewError(http.StatusNotFound, "student_not_found", "student not found")
	ErrGuardianNotFound   = httpx.NewError(http.StatusNotFound, "guardian_not_found", "guardian not found")
	ErrEnrollmentNotFound = httpx.NewError(http.StatusNotFound, "enrollment_not_found", "enrollment not found")
	ErrDocumentNotFound   = httpx.NewError(http.StatusNotFound, "document_not_found", "document not found")

	ErrLastGuardian    = httpx.NewError(http.StatusConflict, "last_guardian", "a student must keep at least one guardian")
	ErrAlreadyLinked   = httpx.NewError(http.StatusConflict, "guardian_already_linked", "this guardian is already linked to the student")
	ErrNotActive       = httpx.NewError(http.StatusConflict, "enrollment_not_active", "only active enrollments can be changed or promoted")
	ErrStudentCodeUsed = httpx.NewError(http.StatusConflict, "duplicate", "this admission number is already used").
				WithDetails(map[string]any{"student_code": "is already used"})
)

// errInvalid builds a 422 with field-level details, matching httpx.Validate.
func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

// errRollTaken reports a roll that is already used in the section.
func errRollTaken(field string, roll int) error {
	return httpx.NewError(http.StatusConflict, "roll_taken", "this roll number is already used in the section").
		WithDetails(map[string]any{field: roll})
}

// errGuardianPhoneTaken tells the client to link the existing guardian instead.
func errGuardianPhoneTaken(field, existingID string) error {
	return httpx.NewError(http.StatusConflict, "guardian_phone_taken",
		"a guardian with this phone already exists; link it by guardian_id").
		WithDetails(map[string]any{field: "is already registered", "existing_guardian_id": existingID})
}
