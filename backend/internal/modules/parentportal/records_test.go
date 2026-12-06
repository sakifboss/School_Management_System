package parentportal_test

import (
	"bytes"
	"io"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// records is the phase-2 data of a test school: a published Half Yearly
// (Asif 85, Bina 60, Chotu 40 in Bangla), a draft Annual exam, February and
// March tuition (Asif paid February), and four notices.
type records struct {
	halfYearly, annual uuid.UUID
	asifPayment        uuid.UUID
	schoolWide         uuid.UUID // everyone
	sixB               uuid.UUID // Class 6 B only (Chotu's section), with a PDF
	guardians6A        uuid.UUID // Class 6 A, guardians only
	teachersOnly       uuid.UUID
	attachment         uuid.UUID
}

func (e *env) newRecords(t *testing.T, s school) records {
	t.Helper()
	ctx := s.admin
	var r records

	// Exams: one published, one still a draft.
	ex, err := e.ex.CreateExam(ctx, exams.ExamInput{ClassID: s.c6, Name: "Half Yearly"})
	require.NoError(t, err)
	require.Len(t, ex.Subjects, 1)
	bangla := ex.Subjects[0].ID
	marks := func(section uuid.UUID, rows map[uuid.UUID]int) {
		var in []exams.MarkInput
		for enr, v := range rows {
			in = append(in, exams.MarkInput{EnrollmentID: enr, CQ: ptr(v)})
		}
		_, err := e.ex.SaveMarks(ctx, ex.ID, bangla, section, in)
		require.NoError(t, err)
	}
	marks(s.sixA, map[uuid.UUID]int{s.asif.Enrollments[0].ID: 85, s.bina.Enrollments[0].ID: 60})
	marks(s.sixB, map[uuid.UUID]int{s.chotu.Enrollments[0].ID: 40})
	_, err = e.ex.Publish(ctx, ex.ID, false)
	require.NoError(t, err)
	r.halfYearly = ex.ID
	draft, err := e.ex.CreateExam(ctx, exams.ExamInput{ClassID: s.c6, Name: "Annual"})
	require.NoError(t, err)
	r.annual = draft.ID

	// Fees: ৳1,200 tuition a month, due on the 10th; Asif paid February.
	head, err := e.fs.CreateFeeHead(ctx, fees.FeeHeadInput{Name: "Tuition Fee"})
	require.NoError(t, err)
	_, err = e.fs.CreateFeeStructure(ctx, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: head.ID, AmountPoisha: 120000, Frequency: fees.Monthly})
	require.NoError(t, err)
	for _, m := range []string{"2026-02-01", "2026-03-01"} {
		_, err := e.fs.GenerateInvoices(ctx, fees.GenerateInput{Month: day(m)})
		require.NoError(t, err)
	}
	feb := day("2026-02-01")
	asifEnr := s.asif.Enrollments[0].ID
	inv, _, err := e.fs.ListInvoices(ctx, fees.InvoiceFilter{EnrollmentID: &asifEnr, Month: &feb}, httpx.Page{Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, inv, 1)
	p, err := e.fs.CollectPayment(ctx, fees.PaymentInput{InvoiceID: inv[0].ID, AmountPoisha: 120000, Method: fees.MethodCash})
	require.NoError(t, err)
	r.asifPayment = p.ID

	// Notices.
	post := func(title string, in notices.NoticeInput) uuid.UUID {
		in.Title, in.Body = title, title+" body"
		n, err := e.ns.CreateNotice(ctx, in)
		require.NoError(t, err)
		return n.ID
	}
	r.schoolWide = post("Victory Day holiday", notices.NoticeInput{})
	r.sixB = post("6-B field trip", notices.NoticeInput{ClassID: &s.c6, SectionID: &s.sixB})
	r.guardians6A = post("6-A parents meeting", notices.NoticeInput{ClassID: &s.c6, SectionID: &s.sixA, AudienceRoles: []string{"guardian"}})
	r.teachersOnly = post("Staff meeting", notices.NoticeInput{AudienceRoles: []string{"teacher"}})
	pdf := []byte("%PDF-1.4 trip permission form")
	a, err := e.ns.AddAttachment(ctx, r.sixB, notices.AttachmentUpload{
		FileName: "permission.pdf", ContentType: "application/pdf", Size: int64(len(pdf)), Body: bytes.NewReader(pdf),
	})
	require.NoError(t, err)
	r.attachment = a.ID
	return r
}

func TestParentResults(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	t.Run("nothing published yet: an empty list", func(t *testing.T) {
		res, err := e.pp.ChildResults(s.jamalCtx, s.asif.ID)
		require.NoError(t, err)
		assert.Equal(t, "Class 6", res.Enrollment.ClassName)
		assert.Empty(t, res.Results)
	})

	r := e.newRecords(t, s)

	t.Run("published results of the child's enrollment", func(t *testing.T) {
		res, err := e.pp.ChildResults(s.jamalCtx, s.asif.ID)
		require.NoError(t, err)
		require.Len(t, res.Results, 1, "the draft Annual exam is not listed")
		assert.Equal(t, "Half Yearly", res.Results[0].ExamName)
		assert.Equal(t, 500, res.Results[0].GPA)
		assert.Equal(t, "A+", res.Results[0].Letter)

		m, err := e.pp.ChildMarksheet(s.jamalCtx, s.asif.ID, r.halfYearly)
		require.NoError(t, err)
		assert.Equal(t, "Asif", m.FullName)
		assert.Equal(t, s.asif.Enrollments[0].ID, m.EnrollmentID)
		require.Len(t, m.Subjects, 1)
		assert.Equal(t, 85, m.Subjects[0].Obtained)
		require.NotNil(t, m.MeritPosition)
		assert.Equal(t, 1, *m.MeritPosition)

		m, err = e.pp.ChildMarksheet(s.jamalCtx, s.chotu.ID, r.halfYearly)
		require.NoError(t, err)
		assert.Equal(t, "Chotu", m.FullName, "the other child, in 6-B")
	})

	t.Run("drafts, unknown exams and other people's children get 404", func(t *testing.T) {
		for _, exam := range []uuid.UUID{r.annual, uuid.New()} {
			_, err := e.pp.ChildMarksheet(s.jamalCtx, s.asif.ID, exam)
			assert.Equal(t, "result_not_found", errCode(t, err))
		}
		_, err := e.pp.ChildMarksheet(s.rinaCtx, s.asif.ID, r.halfYearly)
		assert.Equal(t, "student_not_found", errCode(t, err))
		_, err = e.pp.ChildResults(s.rinaCtx, s.asif.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))
		_, err = e.pp.ChildResults(s.asifCtx, s.asif.ID)
		assert.Equal(t, "not_guardian", errCode(t, err), "the student's own login is not a guardian")
	})

	t.Run("marksheet PDF passes the checks (no renderer in tests)", func(t *testing.T) {
		_, _, err := e.pp.ChildMarksheetPDF(s.jamalCtx, s.asif.ID, r.halfYearly)
		assert.Equal(t, "pdf_unavailable", errCode(t, err))
		_, _, err = e.pp.ChildMarksheetPDF(s.rinaCtx, s.asif.ID, r.halfYearly)
		assert.Equal(t, "student_not_found", errCode(t, err))
	})
}

func TestParentFees(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	r := e.newRecords(t, s)

	t.Run("statement: billed, paid, due and overdue", func(t *testing.T) {
		f, err := e.pp.ChildFees(s.jamalCtx, s.asif.ID)
		require.NoError(t, err)
		assert.Equal(t, "Asif", f.Student.FullName)
		assert.Equal(t, "2026-03-15", f.Date.Format("2006-01-02"))
		assert.EqualValues(t, 240000, f.Billed)
		assert.EqualValues(t, 120000, f.Paid)
		assert.EqualValues(t, 120000, f.Due)
		assert.EqualValues(t, 120000, f.Overdue, "March was due on the 10th")
		require.Len(t, f.Years, 1)
		assert.Equal(t, "2026", f.Years[0].Enrollment.AcademicYearName)
		require.Len(t, f.Years[0].Statement.Invoices, 2)
		paid := 0
		for _, inv := range f.Years[0].Statement.Invoices {
			paid += len(inv.Payments)
		}
		assert.Equal(t, 1, paid)

		c, err := e.pp.ChildFees(s.jamalCtx, s.chotu.ID)
		require.NoError(t, err)
		assert.EqualValues(t, 240000, c.Due)
		assert.EqualValues(t, 240000, c.Overdue)
	})

	t.Run("another guardian's child gets 404", func(t *testing.T) {
		_, err := e.pp.ChildFees(s.rinaCtx, s.asif.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))
		_, err = e.pp.ChildFees(s.jamalCtx, uuid.New())
		assert.Equal(t, "student_not_found", errCode(t, err))
	})

	t.Run("a receipt only for a payment on that child's invoices", func(t *testing.T) {
		_, _, err := e.pp.ChildReceiptPDF(s.jamalCtx, s.asif.ID, r.asifPayment)
		assert.Equal(t, "pdf_unavailable", errCode(t, err), "passed the checks; no renderer in tests")
		_, _, err = e.pp.ChildReceiptPDF(s.jamalCtx, s.chotu.ID, r.asifPayment)
		assert.Equal(t, "payment_not_found", errCode(t, err), "Asif's payment through Chotu's id")
		_, _, err = e.pp.ChildReceiptPDF(s.jamalCtx, s.asif.ID, uuid.New())
		assert.Equal(t, "payment_not_found", errCode(t, err))
		_, _, err = e.pp.ChildReceiptPDF(s.rinaCtx, s.asif.ID, r.asifPayment)
		assert.Equal(t, "student_not_found", errCode(t, err))
	})
}

func TestParentNotices(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	r := e.newRecords(t, s)
	ids := func(list []notices.Notice) []uuid.UUID {
		out := make([]uuid.UUID, len(list))
		for i, n := range list {
			out[i] = n.ID
		}
		return out
	}

	t.Run("the board: school-wide and the children's sections, for guardians", func(t *testing.T) {
		list, total, err := e.pp.Notices(s.jamalCtx, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)
		assert.ElementsMatch(t, []uuid.UUID{r.schoolWide, r.sixB, r.guardians6A}, ids(list))

		list, total, err = e.pp.Notices(s.rinaCtx, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 2, total, "Bina is in 6-A: no 6-B notice")
		assert.ElementsMatch(t, []uuid.UUID{r.schoolWide, r.guardians6A}, ids(list))

		list, total, err = e.pp.Notices(s.jamalCtx, httpx.Page{Page: 2, PageSize: 2})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)
		assert.Len(t, list, 1, "paged")
	})

	t.Run("one notice and its file; others get 404", func(t *testing.T) {
		n, err := e.pp.Notice(s.jamalCtx, r.sixB)
		require.NoError(t, err)
		assert.Equal(t, "6-B field trip", n.Title)
		require.Len(t, n.Attachments, 1)

		a, rc, err := e.pp.NoticeAttachment(s.jamalCtx, r.sixB, r.attachment)
		require.NoError(t, err)
		body, _ := io.ReadAll(rc)
		_ = rc.Close()
		assert.Equal(t, "permission.pdf", a.FileName)
		assert.Equal(t, []byte("%PDF-1.4 trip permission form"), body)

		_, err = e.pp.Notice(s.jamalCtx, r.teachersOnly)
		assert.Equal(t, "notice_not_found", errCode(t, err))
		_, err = e.pp.Notice(s.rinaCtx, r.sixB)
		assert.Equal(t, "notice_not_found", errCode(t, err))
		_, _, err = e.pp.NoticeAttachment(s.rinaCtx, r.sixB, r.attachment)
		assert.Equal(t, "attachment_not_found", errCode(t, err))
	})
}
