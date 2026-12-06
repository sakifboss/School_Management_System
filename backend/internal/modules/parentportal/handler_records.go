package parentportal

import (
	"io"
	"mime"
	"net/http"
	"strconv"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Results, fees and the notice board (Parents panel phase 2).

// twoIDs reads the child id and a second path id.
func twoIDs(r *http.Request, second string) (uuid.UUID, uuid.UUID, error) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	other, err := httpx.PathUUID(r, second)
	return id, other, err
}

// sendPDF streams a generated PDF as a download.
func sendPDF(w http.ResponseWriter, name string, body io.Reader) {
	w.Header().Set("Content-Type", "application/pdf")
	// mime.FormatMediaType quotes and escapes the filename (also non-ASCII).
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = io.Copy(w, body)
}

func (h *Handler) results(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	res, err := h.svc.ChildResults(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := resultsResponse{Enrollment: *studentportal.ToEnrollment(&res.Enrollment), Results: make([]exams.ResultSummaryResponse, len(res.Results))}
	for i, x := range res.Results {
		out.Results[i] = exams.ToResultSummaryResponse(x)
	}
	httpx.JSON(w, http.StatusOK, out)
}

func (h *Handler) marksheet(w http.ResponseWriter, r *http.Request) {
	id, examID, err := twoIDs(r, "examId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	m, err := h.svc.ChildMarksheet(r.Context(), id, examID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, exams.ToMarksheetResponse(m))
}

func (h *Handler) marksheetPDF(w http.ResponseWriter, r *http.Request) {
	id, examID, err := twoIDs(r, "examId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	name, body, err := h.svc.ChildMarksheetPDF(r.Context(), id, examID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	sendPDF(w, name, body)
}

func (h *Handler) fees(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	f, err := h.svc.ChildFees(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toFeesResponse(f))
}

func (h *Handler) receiptPDF(w http.ResponseWriter, r *http.Request) {
	id, paymentID, err := twoIDs(r, "paymentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	name, body, err := h.svc.ChildReceiptPDF(r.Context(), id, paymentID)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	sendPDF(w, name, body)
}

func (h *Handler) notices(w http.ResponseWriter, r *http.Request) {
	p := httpx.ParsePage(r)
	list, total, err := h.svc.Notices(r.Context(), p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	out := make([]notices.NoticeResponse, len(list))
	for i, n := range list {
		out[i] = notices.ToResponse(n)
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(out, p, total))
}

func (h *Handler) notice(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	n, err := h.svc.Notice(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, notices.ToResponse(n))
}

func (h *Handler) noticeAttachment(w http.ResponseWriter, r *http.Request) {
	id, aid, err := twoIDs(r, "attachmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	a, rc, err := h.svc.NoticeAttachment(r.Context(), id, aid)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	defer func() { _ = rc.Close() }()
	w.Header().Set("Content-Type", a.ContentType)
	w.Header().Set("Content-Length", strconv.FormatInt(a.SizeBytes, 10))
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": a.FileName}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = io.Copy(w, rc)
}

// ------------------------------------------------------------------ DTOs

type resultsResponse struct {
	Enrollment studentportal.EnrollmentResponse `json:"enrollment"`
	Results    []exams.ResultSummaryResponse    `json:"results"`
}

// moneyResponse is a set of totals in poisha.
type moneyResponse struct {
	BilledPoisha   int64 `json:"billed_poisha"`
	DiscountPoisha int64 `json:"discount_poisha"`
	PaidPoisha     int64 `json:"paid_poisha"`
	DuePoisha      int64 `json:"due_poisha"`
}

type feeYearResponse struct {
	Enrollment studentportal.EnrollmentResponse `json:"enrollment"`
	moneyResponse
	Invoices []fees.InvoiceResponse `json:"invoices"`
}

type feesResponse struct {
	Date    httpx.Date               `json:"date"`
	Student studentportal.StudentRef `json:"student"`
	moneyResponse
	OverduePoisha int64             `json:"overdue_poisha"`
	Years         []feeYearResponse `json:"years"`
}

func toFeesResponse(f FeeStatement) feesResponse {
	out := feesResponse{
		Date: httpx.NewDate(f.Date), Student: studentportal.ToStudentRef(f.Student),
		moneyResponse: moneyResponse{BilledPoisha: f.Billed, DiscountPoisha: f.Discount, PaidPoisha: f.Paid, DuePoisha: f.Due},
		OverduePoisha: f.Overdue, Years: make([]feeYearResponse, len(f.Years)),
	}
	for i, y := range f.Years {
		st := y.Statement
		yr := feeYearResponse{
			Enrollment: *studentportal.ToEnrollment(&y.Enrollment),
			moneyResponse: moneyResponse{
				BilledPoisha: st.BilledPoisha, DiscountPoisha: st.DiscountPoisha, PaidPoisha: st.PaidPoisha, DuePoisha: st.DuePoisha,
			},
			Invoices: make([]fees.InvoiceResponse, len(st.Invoices)),
		}
		for j, inv := range st.Invoices {
			yr.Invoices[j] = fees.ToInvoiceResponse(inv)
		}
		out.Years[i] = yr
	}
	return out
}
