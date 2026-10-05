package academics

import (
	"net/http"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

var (
	ErrYearNotFound    = httpx.NewError(http.StatusNotFound, "academic_year_not_found", "academic year not found")
	ErrClassNotFound   = httpx.NewError(http.StatusNotFound, "class_not_found", "class not found")
	ErrSectionNotFound = httpx.NewError(http.StatusNotFound, "section_not_found", "section not found")
	ErrSubjectNotFound = httpx.NewError(http.StatusNotFound, "subject_not_found", "subject not found")
	ErrNoActiveYear    = httpx.NewError(http.StatusNotFound, "no_active_academic_year", "no academic year is active")

	ErrActiveYearDelete = httpx.NewError(http.StatusConflict, "academic_year_active", "the active academic year cannot be deleted; activate another year first")
	ErrClassHasSections = httpx.NewError(http.StatusConflict, "class_has_sections", "delete the class's sections first")
	ErrSubjectInUse     = httpx.NewError(http.StatusConflict, "subject_in_use", "remove this subject from all classes first")
	ErrSectionInUse     = httpx.NewError(http.StatusConflict, "section_in_use", "this section is still in use (enrolled students or teacher assignments)")
	ErrYearInUse        = httpx.NewError(http.StatusConflict, "academic_year_in_use", "students are enrolled in this academic year")
)

// errDuplicate builds a 409 that points at the offending field.
func errDuplicate(field, msg string) error {
	return httpx.NewError(http.StatusConflict, "duplicate", msg).WithDetails(map[string]any{field: "is already used"})
}

// errInvalid builds a 422 with field-level details, matching httpx.Validate.
func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}
