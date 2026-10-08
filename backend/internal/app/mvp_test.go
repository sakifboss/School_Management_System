package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/app"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// "Today" for the whole flow: Sunday 15 March 2026, 11:00 in Dhaka.
var today = time.Date(2026, 3, 15, 11, 0, 0, 0, time.FixedZone("BDT", 6*3600))

// client talks to the real server over HTTP, as the frontend would.
type client struct {
	t     *testing.T
	base  string
	token string
}

type resp struct {
	status int
	header http.Header
	body   []byte
}

func (r resp) json(t *testing.T) map[string]any {
	t.Helper()
	var m map[string]any
	require.NoError(t, json.Unmarshal(r.body, &m), string(r.body))
	return m
}

func (c client) do(method, path string, body any) resp {
	c.t.Helper()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		require.NoError(c.t, err)
		rd = bytes.NewReader(b)
	}
	return c.raw(method, path, "application/json", rd)
}

func (c client) raw(method, path, contentType string, body io.Reader) resp {
	c.t.Helper()
	req, err := http.NewRequestWithContext(context.Background(), method, c.base+"/api/v1"+path, body)
	require.NoError(c.t, err)
	if body != nil {
		req.Header.Set("Content-Type", contentType)
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	res, err := http.DefaultClient.Do(req)
	require.NoError(c.t, err)
	defer func() { _ = res.Body.Close() }()
	b, err := io.ReadAll(res.Body)
	require.NoError(c.t, err)
	return resp{status: res.StatusCode, header: res.Header, body: b}
}

// ok asserts the status and returns the JSON body.
func (c client) ok(want int, method, path string, body any) map[string]any {
	c.t.Helper()
	r := c.do(method, path, body)
	require.Equal(c.t, want, r.status, "%s %s: %s", method, path, r.body)
	if len(r.body) == 0 {
		return nil
	}
	return r.json(c.t)
}

func (c client) login(email, password string) client {
	c.t.Helper()
	anon := client{t: c.t, base: c.base}
	b := anon.ok(200, "POST", "/auth/login", map[string]any{"email": email, "password": password})
	return client{t: c.t, base: c.base, token: b["access_token"].(string)}
}

func id(m map[string]any) string { return m["id"].(string) }

// TestMVPFlow walks one school through the whole MVP over HTTP: setup,
// admission, staff, attendance, exams and results, fees and receipts,
// notices and the three dashboards, plus tenant isolation.
func TestMVPFlow(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := auth.NewTokenIssuer("mvp-e2e-secret-at-least-32-characters!", 15*time.Minute)
	require.NoError(t, err)
	hasher := auth.NewPasswordHasher(bcrypt.MinCost)
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)
	var renderer app.PDFRenderer
	if url := os.Getenv("CHROME_URL"); url != "" {
		renderer = pdf.NewChrome(url)
	}
	srv := httptest.NewServer(app.NewRouter(app.Options{
		Pool: pool, Logger: discard, Tokens: tokens, Hasher: hasher, Store: store, PDF: renderer,
		Clock: func() time.Time { return today }, RefreshTTL: time.Hour, ResetTTL: time.Hour,
		FrontendOrigins: []string{"http://localhost:5173"},
	}))
	t.Cleanup(srv.Close)

	// Bootstrap (what the seed / platform admin does): a school and its admin.
	authSvc := authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: hasher, Tokens: tokens, Notifier: authmod.ConsoleNotifier{Log: discard}, Logger: discard,
		Config: authmod.Config{RefreshTTL: time.Hour, ResetTTL: time.Hour},
	})
	newSchool := func(code, adminEmail string) uuid.UUID {
		sid := testutil.CreateSchool(t, pool, code)
		_, err := authSvc.CreateUser(testutil.SchoolCtx(sid), authmod.CreateUserInput{
			SchoolID: &sid, Email: adminEmail, Password: "Admin@12345", FullName: "Head Teacher", Roles: []string{"school_admin"},
		})
		require.NoError(t, err)
		return sid
	}
	code := "mvp" + uuid.NewString()[:6]
	newSchool(code, "admin@"+code+".test")
	base := client{t: t, base: srv.URL}

	admin := base.login("admin@"+code+".test", "Admin@12345")
	me := admin.ok(200, "GET", "/me", nil)
	assert.Contains(t, me["permissions"], "dashboard:admin")

	// ---- 1. academic setup
	year := admin.ok(201, "POST", "/academic-years", map[string]any{"name": "2026", "start_date": "2026-01-01", "end_date": "2026-12-31"})
	admin.ok(200, "POST", "/academic-years/"+id(year)+"/activate", nil)
	class6 := admin.ok(201, "POST", "/classes", map[string]any{"name": "Class 6", "numeric_level": 6})
	sixA := admin.ok(201, "POST", "/classes/"+id(class6)+"/sections", map[string]any{"name": "A", "capacity": 40})
	bangla := admin.ok(201, "POST", "/subjects", map[string]any{"code": "101", "name": "Bangla", "name_bn": "বাংলা",
		"cq_full_marks": 70, "cq_pass_marks": 23, "mcq_full_marks": 30, "mcq_pass_marks": 10})
	english := admin.ok(201, "POST", "/subjects", map[string]any{"code": "107", "name": "English", "cq_full_marks": 100, "cq_pass_marks": 33})
	admin.ok(200, "PUT", "/classes/"+id(class6)+"/subjects", map[string]any{"subjects": []map[string]any{
		{"subject_id": id(bangla)}, {"subject_id": id(english)},
	}})

	// ---- 2. admissions (student + guardian + enrollment in one request)
	enrollments := make([]string, 3)
	for i, name := range []string{"Asif Rahman", "Bina Akter", "Chotu Mia"} {
		p := admin.ok(201, "POST", "/students/admissions", map[string]any{
			"student":    map[string]any{"full_name": name, "gender": "male", "date_of_birth": "2014-05-20"},
			"guardians":  []map[string]any{{"guardian": map[string]any{"full_name": name + " Sr", "phone": "0171100000" + string(rune('1'+i))}, "relation": "father"}},
			"enrollment": map[string]any{"class_id": id(class6), "section_id": id(sixA), "roll": i + 1},
		})
		enrollments[i] = p["enrollments"].([]any)[0].(map[string]any)["id"].(string)
	}

	// ---- 3. staff: a teacher (class teacher of 6-A, teaches both subjects) and an accountant
	tch := admin.ok(201, "POST", "/staff", map[string]any{"employee_code": "T-1", "full_name": "Karim Hossain", "staff_type": "teacher", "gender": "male"})
	admin.ok(201, "POST", "/staff/"+id(tch)+"/account", map[string]any{"email": "karim@" + code + ".test", "password": "Teacher@12345"})
	admin.ok(200, "PUT", "/class-teachers/"+id(sixA), map[string]any{"staff_id": id(tch)})
	for _, sub := range []map[string]any{bangla, english} {
		admin.ok(201, "POST", "/teacher-assignments", map[string]any{"staff_id": id(tch), "section_id": id(sixA), "subject_id": id(sub)})
	}
	acc := admin.ok(201, "POST", "/staff", map[string]any{"employee_code": "A-1", "full_name": "Nasrin Akter", "staff_type": "accountant", "gender": "female"})
	admin.ok(201, "POST", "/staff/"+id(acc)+"/account", map[string]any{"email": "nasrin@" + code + ".test", "password": "Account@12345"})

	teacher := base.login("karim@"+code+".test", "Teacher@12345")
	accountant := base.login("nasrin@"+code+".test", "Account@12345")

	// ---- 4. attendance: the teacher marks 6-A for today
	d := teacher.ok(200, "GET", "/dashboard/teacher", nil)
	require.Len(t, d["sections"], 1)
	assert.Equal(t, false, d["sections"].([]any)[0].(map[string]any)["attendance_marked"])
	teacher.ok(200, "PUT", "/attendance/sections/"+id(sixA), map[string]any{"records": []map[string]any{
		{"enrollment_id": enrollments[0], "status": "present"},
		{"enrollment_id": enrollments[1], "status": "present"},
		{"enrollment_id": enrollments[2], "status": "absent"},
	}})
	assert.Equal(t, 403, accountant.do("PUT", "/attendance/sections/"+id(sixA), map[string]any{"records": []any{}}).status)

	// ---- 5. exam: created by the admin, marks by the teacher, published by the admin
	exam := admin.ok(201, "POST", "/exams", map[string]any{"class_id": id(class6), "name": "Half Yearly"})
	exam = admin.ok(200, "GET", "/exams/"+id(exam), nil)
	subjects := map[string]string{} // code -> exam subject id
	for _, s := range exam["subjects"].([]any) {
		m := s.(map[string]any)
		subjects[m["code"].(string)] = id(m)
	}
	marks := func(code string, rows []map[string]any) {
		teacher.ok(200, "PUT", "/exams/"+id(exam)+"/marks", map[string]any{"exam_subject_id": subjects[code], "section_id": id(sixA), "rows": rows})
	}
	marks("101", []map[string]any{
		{"enrollment_id": enrollments[0], "cq": 60, "mcq": 25}, // 85 -> A+
		{"enrollment_id": enrollments[1], "cq": 45, "mcq": 20}, // 65 -> A-
		{"enrollment_id": enrollments[2], "cq": 50, "mcq": 5},  // MCQ below pass -> F
	})
	marks("107", []map[string]any{
		{"enrollment_id": enrollments[0], "cq": 90},
		{"enrollment_id": enrollments[1], "cq": 72},
		{"enrollment_id": enrollments[2], "cq": 50},
	})
	assert.Equal(t, 403, teacher.do("POST", "/exams/"+id(exam)+"/publish", map[string]any{}).status)
	admin.ok(200, "POST", "/exams/"+id(exam)+"/publish", map[string]any{"allow_missing": false})
	res := admin.ok(200, "GET", "/exams/"+id(exam)+"/results?section_id="+id(sixA), nil)
	assert.EqualValues(t, 2, res["passed"])
	assert.EqualValues(t, 1, res["failed"])
	rows := res["data"].([]any)
	first := rows[0].(map[string]any)
	assert.Equal(t, "Asif Rahman", first["full_name"])
	assert.Equal(t, "5.00", first["gpa"])
	assert.EqualValues(t, 1, first["merit_position"])
	last := rows[2].(map[string]any)
	assert.Equal(t, "0.00", last["gpa"], "compulsory F -> GPA 0.00")
	// Marks are locked once published.
	assert.Equal(t, 409, teacher.do("PUT", "/exams/"+id(exam)+"/marks", map[string]any{"exam_subject_id": subjects["107"], "section_id": id(sixA),
		"rows": []map[string]any{{"enrollment_id": enrollments[2], "cq": 80}}}).status)

	// ---- 6. fees: setup, idempotent invoices, payments and receipts
	head := accountant.ok(201, "POST", "/fee-heads", map[string]any{"name": "Tuition Fee", "name_bn": "বেতন"})
	accountant.ok(201, "POST", "/fee-structures", map[string]any{"class_id": id(class6), "fee_head_id": id(head), "amount_poisha": 120000, "frequency": "monthly"})
	g := accountant.ok(200, "POST", "/invoices/generate", map[string]any{"month": "2026-03"})
	assert.EqualValues(t, 3, g["created"])
	g = accountant.ok(200, "POST", "/invoices/generate", map[string]any{"month": "2026-03"})
	assert.EqualValues(t, 0, g["created"], "idempotent")
	assert.EqualValues(t, 3, g["skipped"])

	inv := accountant.ok(200, "GET", "/invoices?month=2026-03&enrollment_id="+enrollments[0], nil)["data"].([]any)[0].(map[string]any)
	pay := accountant.ok(201, "POST", "/payments", map[string]any{"invoice_id": id(inv), "amount_poisha": 120000, "method": "cash"})
	assert.Equal(t, "RCP-2026-000001", pay["receipt_no"])
	inv2 := accountant.ok(200, "GET", "/invoices?month=2026-03&enrollment_id="+enrollments[1], nil)["data"].([]any)[0].(map[string]any)
	accountant.ok(201, "POST", "/payments", map[string]any{"invoice_id": id(inv2), "amount_poisha": 50000, "method": "bank", "reference": "DBBL-123"})
	assert.Equal(t, 422, accountant.do("POST", "/payments", map[string]any{"invoice_id": id(inv2), "amount_poisha": 999999}).status, "more than the due")
	assert.Equal(t, 403, accountant.do("POST", "/invoices/"+id(inv2)+"/discount", map[string]any{"amount_poisha": 1000, "reason": "sibling"}).status)
	admin.ok(200, "POST", "/invoices/"+id(inv2)+"/discount", map[string]any{"amount_poisha": 10000, "reason": "sibling discount"})

	receipt := accountant.do("GET", "/payments/"+id(pay)+"/receipt.pdf", nil)
	if renderer == nil {
		assert.Equal(t, 503, receipt.status)
	} else {
		require.Equal(t, 200, receipt.status, string(receipt.body))
		assert.True(t, bytes.HasPrefix(receipt.body, []byte("%PDF-")))
	}
	dues := accountant.ok(200, "GET", "/fees/dues?month=2026-03", nil)
	assert.EqualValues(t, 2, dues["totals"].(map[string]any)["invoices"])
	assert.EqualValues(t, 120000*3-120000-50000-10000, dues["totals"].(map[string]any)["due_poisha"])
	assert.Equal(t, 403, teacher.do("GET", "/fees/dues", nil).status)

	// ---- 7. notices with an attachment, targeted at Class 6
	notice := admin.ok(201, "POST", "/notices", map[string]any{"title": "Half-yearly results published", "class_id": id(class6), "is_pinned": true})
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("file", "results.pdf")
	require.NoError(t, err)
	_, _ = fw.Write([]byte("%PDF-1.4\n% results\n"))
	require.NoError(t, mw.Close())
	att := admin.raw("POST", "/notices/"+id(notice)+"/attachments", mw.FormDataContentType(), &buf)
	require.Equal(t, 201, att.status, string(att.body))
	board := teacher.ok(200, "GET", "/notices", nil)["data"].([]any)
	require.Len(t, board, 1)
	assert.Len(t, board[0].(map[string]any)["attachments"], 1)
	file := teacher.do("GET", "/notices/"+id(notice)+"/attachments/"+id(att.json(t)), nil)
	assert.Equal(t, 200, file.status)
	assert.True(t, strings.HasPrefix(string(file.body), "%PDF-"))
	assert.Equal(t, 403, teacher.do("POST", "/notices", map[string]any{"title": "x"}).status)

	// ---- 8. dashboards
	ad := admin.ok(200, "GET", "/dashboard/admin", nil)
	assert.EqualValues(t, 3, ad["active_students"])
	assert.EqualValues(t, 2, ad["active_staff"])
	at := ad["attendance_today"].(map[string]any)
	assert.EqualValues(t, 1, at["sections_marked"])
	assert.InDelta(t, 66.67, at["percentage"], 0.001)
	assert.EqualValues(t, 1, ad["exams"].(map[string]any)["published"])
	f := ad["fees"].(map[string]any)
	assert.EqualValues(t, 170000, f["collected_today"].(map[string]any)["amount_poisha"])
	assert.EqualValues(t, 360000, f["this_month"].(map[string]any)["total_poisha"])
	assert.Len(t, ad["notices"], 1)

	td := teacher.ok(200, "GET", "/dashboard/teacher", nil)
	assert.Equal(t, true, td["sections"].([]any)[0].(map[string]any)["attendance_marked"])
	assert.Len(t, td["subjects"], 2)
	assert.Empty(t, td["draft_exams"], "the exam is published")

	cd := accountant.ok(200, "GET", "/dashboard/accountant", nil)
	cf := cd["fees"].(map[string]any)
	assert.EqualValues(t, 120000, cf["collected_today"].(map[string]any)["by_method"].(map[string]any)["cash"])
	assert.EqualValues(t, 50000, cf["collected_today"].(map[string]any)["by_method"].(map[string]any)["bank"])
	assert.Len(t, cf["recent_payments"], 2)
	assert.Equal(t, 403, teacher.do("GET", "/dashboard/admin", nil).status)

	// ---- 9. tenant isolation: another school's admin sees none of it
	other := "mvp" + uuid.NewString()[:6]
	newSchool(other, "admin@"+other+".test")
	outsider := base.login("admin@"+other+".test", "Admin@12345")
	assert.Equal(t, 404, outsider.do("GET", "/exams/"+id(exam), nil).status)
	assert.Equal(t, 404, outsider.do("GET", "/invoices/"+id(inv), nil).status)
	assert.Equal(t, 404, outsider.do("GET", "/notices/"+id(notice), nil).status)
	od := outsider.ok(200, "GET", "/dashboard/admin", nil)
	assert.EqualValues(t, 0, od["active_students"])
	assert.Empty(t, outsider.ok(200, "GET", "/notices", nil)["data"])
}
