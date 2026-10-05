package httpx_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

type createReq struct {
	FullName string `json:"full_name" validate:"required,min=2"`
	Email    string `json:"email" validate:"required,email"`
	Age      int    `json:"age" validate:"gte=3,lte=30"`
}

type envelope struct {
	Error struct {
		Code    string         `json:"code"`
		Message string         `json:"message"`
		Details map[string]any `json:"details"`
	} `json:"error"`
}

func TestDecode(t *testing.T) {
	// Table-driven test: each case is one row; t.Run gives each its own name.
	tests := []struct {
		name        string
		body        string
		contentType string
		wantStatus  int // 0 means no error expected
		wantDetail  string
	}{
		{name: "valid", body: `{"full_name":"Rahim","email":"r@x.com","age":10}`, contentType: "application/json"},
		{name: "empty body", body: ``, wantStatus: 400},
		{name: "bad json", body: `{"full_name":`, wantStatus: 400},
		{name: "unknown field", body: `{"full_name":"Rahim","email":"r@x.com","age":10,"school_id":"x"}`, wantStatus: 400, wantDetail: "school_id"},
		{name: "wrong type", body: `{"full_name":"Rahim","email":"r@x.com","age":"ten"}`, wantStatus: 400, wantDetail: "age"},
		{name: "validation", body: `{"full_name":"R","email":"nope","age":10}`, wantStatus: 422, wantDetail: "email"},
		{name: "trailing data", body: `{"full_name":"Rahim","email":"r@x.com","age":10}{}`, wantStatus: 400},
		{name: "wrong content type", body: `{}`, contentType: "text/plain", wantStatus: 415},
		{name: "too large", body: `{"full_name":"` + strings.Repeat("a", httpx.MaxBodyBytes) + `"}`, wantStatus: 413},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.body))
			if tc.contentType != "" {
				r.Header.Set("Content-Type", tc.contentType)
			}
			var dst createReq
			err := httpx.Decode(httptest.NewRecorder(), r, &dst)

			if tc.wantStatus == 0 {
				require.NoError(t, err)
				assert.Equal(t, "Rahim", dst.FullName)
				return
			}
			require.Error(t, err)
			ae := httpx.AsAppError(err)
			assert.Equal(t, tc.wantStatus, ae.Status)
			if tc.wantDetail != "" {
				assert.Contains(t, ae.Details, tc.wantDetail)
			}
		})
	}
}

type embeddedBase struct {
	Name string `json:"name" validate:"required"`
}

type withEmbedded struct {
	embeddedBase
	Extra string `json:"extra" validate:"required"`
}

func TestValidationPathsSkipEmbeddedStructs(t *testing.T) {
	ae := httpx.AsAppError(httpx.Validate(&withEmbedded{}))
	assert.Equal(t, "is required", ae.Details["name"])
	assert.Equal(t, "is required", ae.Details["extra"])
}

func TestValidationDetailsUseJSONNames(t *testing.T) {
	err := httpx.Validate(&createReq{FullName: "", Email: "x", Age: 1})
	ae := httpx.AsAppError(err)
	assert.Equal(t, httpx.CodeValidation, ae.Code)
	assert.Equal(t, "is required", ae.Details["full_name"])
	assert.Equal(t, "must be a valid email", ae.Details["email"])
	assert.Equal(t, "must be greater than or equal to 3", ae.Details["age"])
}

func TestErrorEnvelope(t *testing.T) {
	t.Run("app error", func(t *testing.T) {
		w := httptest.NewRecorder()
		httpx.Error(w, httptest.NewRequest("GET", "/", nil), httpx.ErrNotFound)

		assert.Equal(t, 404, w.Code)
		var env envelope
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &env))
		assert.Equal(t, "not_found", env.Error.Code)
		assert.NotNil(t, env.Error.Details, "details must be {} not null")
	})

	t.Run("wrapped app error keeps its status", func(t *testing.T) {
		w := httptest.NewRecorder()
		err := fmt.Errorf("load student: %w", httpx.ErrForbidden)
		httpx.Error(w, httptest.NewRequest("GET", "/", nil), err)
		assert.Equal(t, 403, w.Code)
	})

	t.Run("unknown error becomes 500 without leaking", func(t *testing.T) {
		w := httptest.NewRecorder()
		httpx.Error(w, httptest.NewRequest("GET", "/", nil), errors.New("pq: password=secret"))
		assert.Equal(t, 500, w.Code)
		assert.NotContains(t, w.Body.String(), "secret")
	})
}

func TestParsePage(t *testing.T) {
	tests := []struct {
		query            string
		wantPage, wantSz int
	}{
		{"", 1, 20},
		{"page=3&page_size=10", 3, 10},
		{"page=0&page_size=-5", 1, 20},
		{"page=abc&page_size=1000", 1, 100},
	}
	for _, tc := range tests {
		t.Run(tc.query, func(t *testing.T) {
			p := httpx.ParsePage(httptest.NewRequest("GET", "/?"+tc.query, nil))
			assert.Equal(t, tc.wantPage, p.Page)
			assert.Equal(t, tc.wantSz, p.PageSize)
		})
	}
	p := httpx.Page{Page: 3, PageSize: 10}
	assert.EqualValues(t, 20, p.Offset())
	assert.EqualValues(t, 10, p.Limit())
}

func TestNewList(t *testing.T) {
	l := httpx.NewList[string](nil, httpx.Page{Page: 1, PageSize: 20}, 41)
	assert.NotNil(t, l.Data)
	assert.Equal(t, 3, l.Meta.TotalPages)

	b, _ := json.Marshal(l)
	assert.Contains(t, string(b), `"data":[]`)
}

func TestRecoverer(t *testing.T) {
	h := httpx.Recoverer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("boom")
	}))
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))

	assert.Equal(t, 500, w.Code)
	var env envelope
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &env))
	assert.Equal(t, "internal_error", env.Error.Code)
}

func TestDateJSON(t *testing.T) {
	var v struct {
		D httpx.Date `json:"d"`
	}
	require.NoError(t, json.Unmarshal([]byte(`{"d":"2026-01-31"}`), &v))
	assert.Equal(t, 2026, v.D.Year())
	b, err := json.Marshal(v)
	require.NoError(t, err)
	assert.JSONEq(t, `{"d":"2026-01-31"}`, string(b))

	assert.Error(t, json.Unmarshal([]byte(`{"d":"31/01/2026"}`), &v))
	assert.Error(t, json.Unmarshal([]byte(`{"d":20260131}`), &v))

	b, _ = json.Marshal(struct{ D httpx.Date }{})
	assert.JSONEq(t, `{"D":null}`, string(b))
}
