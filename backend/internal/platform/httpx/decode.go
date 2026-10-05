package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"reflect"
	"strings"

	"github.com/go-playground/validator/v10"
)

// MaxBodyBytes caps JSON request bodies at 1 MiB.
const MaxBodyBytes = 1 << 20

// validate is created once: validator caches struct metadata internally,
// so sharing one instance across goroutines is both safe and faster.
var validate = newValidator()

func newValidator() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	// Report field names using their json tag ("full_name") instead of the
	// Go field name ("FullName") so the frontend can map errors to inputs.
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		// Embedded structs have no JSON name of their own (their fields are
		// promoted), so mark them and drop them from the path later.
		if f.Anonymous && f.Tag.Get("json") == "" {
			return embeddedMarker
		}
		name := strings.SplitN(f.Tag.Get("json"), ",", 2)[0]
		if name == "-" {
			return ""
		}
		return name
	})
	return v
}

// Decode reads a JSON body into dst (a pointer) and runs struct validation.
// Unknown fields are rejected so typos in clients surface immediately.
func Decode(w http.ResponseWriter, r *http.Request, dst any) error {
	if ct := r.Header.Get("Content-Type"); ct != "" {
		mt, _, err := mime.ParseMediaType(ct)
		if err != nil || mt != "application/json" {
			return NewError(http.StatusUnsupportedMediaType, CodeUnsupportedMT, "Content-Type must be application/json")
		}
	}

	// MaxBytesReader stops reading after the limit and makes Decode fail with
	// *http.MaxBytesError, which we turn into a 413.
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return decodeError(err)
	}
	// A second Decode must hit EOF; otherwise the body had trailing data.
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return NewError(http.StatusBadRequest, CodeBadRequest, "request body must contain a single JSON object")
	}
	return Validate(dst)
}

// Validate runs `validate:"..."` struct tags and returns a 422 AppError with
// details like {"email": "must be a valid email"}.
func Validate(v any) error {
	err := validate.Struct(v)
	if err == nil {
		return nil
	}
	var verrs validator.ValidationErrors
	if !errors.As(err, &verrs) {
		return fmt.Errorf("validate: %w", err)
	}
	details := make(map[string]any, len(verrs))
	for _, fe := range verrs {
		details[fieldPath(fe)] = message(fe)
	}
	return NewError(http.StatusUnprocessableEntity, CodeValidation, "some fields are invalid").WithDetails(details)
}

// embeddedMarker names embedded structs in validator paths so fieldPath can
// remove them: "createStaffRequest.~.employee_code" -> "employee_code".
const embeddedMarker = "~"

// fieldPath drops the top-level struct name and embedded-struct segments:
// "CreateReq.guardian.phone" -> "guardian.phone".
func fieldPath(fe validator.FieldError) string {
	parts := strings.Split(fe.Namespace(), ".")
	if len(parts) > 1 {
		parts = parts[1:]
	}
	out := parts[:0]
	for _, p := range parts {
		if p != embeddedMarker {
			out = append(out, p)
		}
	}
	return strings.Join(out, ".")
}

func message(fe validator.FieldError) string {
	switch fe.Tag() {
	case "required":
		return "is required"
	case "email":
		return "must be a valid email"
	case "min":
		return "must be at least " + fe.Param()
	case "max":
		return "must be at most " + fe.Param()
	case "len":
		return "must have length " + fe.Param()
	case "oneof":
		return "must be one of: " + fe.Param()
	case "uuid", "uuid4", "uuid7":
		return "must be a valid UUID"
	case "gte":
		return "must be greater than or equal to " + fe.Param()
	case "lte":
		return "must be less than or equal to " + fe.Param()
	default:
		return "is invalid (" + fe.Tag() + ")"
	}
}

func decodeError(err error) error {
	var syntaxErr *json.SyntaxError
	var typeErr *json.UnmarshalTypeError
	var maxErr *http.MaxBytesError
	switch {
	case errors.As(err, &maxErr):
		return NewError(http.StatusRequestEntityTooLarge, CodeTooLarge, "request body is too large")
	case errors.Is(err, io.EOF):
		return NewError(http.StatusBadRequest, CodeBadRequest, "request body is empty")
	case errors.As(err, &syntaxErr), errors.Is(err, io.ErrUnexpectedEOF):
		return NewError(http.StatusBadRequest, CodeBadRequest, "request body is not valid JSON")
	case errors.As(err, &typeErr):
		return NewError(http.StatusBadRequest, CodeBadRequest, "wrong type for a field").
			WithDetails(map[string]any{typeErr.Field: "must be " + typeErr.Type.String()})
	case strings.HasPrefix(err.Error(), "json: unknown field "):
		field := strings.Trim(strings.TrimPrefix(err.Error(), "json: unknown field "), `"`)
		return NewError(http.StatusBadRequest, CodeBadRequest, "unknown field in request body").
			WithDetails(map[string]any{field: "is not allowed"})
	case strings.HasPrefix(err.Error(), "date must"):
		return NewError(http.StatusBadRequest, CodeBadRequest, err.Error())
	default:
		return NewError(http.StatusBadRequest, CodeBadRequest, "could not read request body")
	}
}
