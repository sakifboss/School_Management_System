package fees

import (
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Handler maps HTTP to the fees service.
type Handler struct {
	svc Service
}

// NewHandler builds the fees HTTP handler.
func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

// Routes mounts the fees endpoints.
func (h *Handler) Routes(r chi.Router, authn func(http.Handler) http.Handler) {
	read := auth.RequirePermission(PermRead)
	write := auth.RequirePermission(PermWrite)
	pay := auth.RequirePermission(PermPayments)
	waive := auth.RequirePermission(PermWaive)

	r.Group(func(r chi.Router) {
		r.Use(authn)
		r.Route("/fee-heads", func(r chi.Router) {
			r.With(read).Get("/", h.listHeads)
			r.With(write).Post("/", h.createHead)
			r.With(write).Put("/{id}", h.updateHead)
			r.With(write).Delete("/{id}", h.deleteHead)
		})
		r.Route("/fee-structures", func(r chi.Router) {
			r.With(read).Get("/", h.listStructures)
			r.With(write).Post("/", h.createStructure)
			r.With(write).Put("/{id}", h.updateStructure)
			r.With(write).Delete("/{id}", h.deleteStructure)
		})
		r.Route("/invoices", func(r chi.Router) {
			r.With(read).Get("/", h.listInvoices)
			r.With(write).Post("/generate", h.generate)
			r.With(read).Get("/{id}", h.getInvoice)
			r.With(waive).Post("/{id}/discount", h.discount)
			r.With(waive).Post("/{id}/cancel", h.cancel)
		})
		r.Route("/payments", func(r chi.Router) {
			r.With(pay).Post("/", h.collect)
			r.With(read).Get("/{id}", h.getPayment)
			r.With(read).Get("/{id}/receipt.pdf", h.receipt)
		})
		r.Route("/fees", func(r chi.Router) {
			r.With(read).Get("/dues", h.dues)
			r.With(read).Get("/collections", h.collections)
			r.With(read).Get("/statements/{enrollmentId}", h.statement)
		})
	})
}

// ---- query helpers

func qUUID(r *http.Request, name string, bad map[string]any) *uuid.UUID {
	v := r.URL.Query().Get(name)
	if v == "" {
		return nil
	}
	id, err := uuid.Parse(v)
	if err != nil {
		bad[name] = "must be a valid UUID"
		return nil
	}
	return &id
}

func qMonth(r *http.Request, name string, bad map[string]any) *time.Time {
	v := r.URL.Query().Get(name)
	if v == "" {
		return nil
	}
	m, err := time.Parse("2006-01", v)
	if err != nil {
		bad[name] = "must look like 2026-03"
		return nil
	}
	return &m
}

func qDate(r *http.Request, name string, def time.Time, bad map[string]any) time.Time {
	v := r.URL.Query().Get(name)
	if v == "" {
		return def
	}
	d, err := time.Parse(time.DateOnly, v)
	if err != nil {
		bad[name] = "must look like 2026-03-15"
	}
	return d
}

func (h *Handler) filter(r *http.Request) (InvoiceFilter, map[string]any) {
	bad := map[string]any{}
	f := InvoiceFilter{
		Month: qMonth(r, "month", bad), ClassID: qUUID(r, "class_id", bad), SectionID: qUUID(r, "section_id", bad),
		EnrollmentID: qUUID(r, "enrollment_id", bad), Status: r.URL.Query().Get("status"),
	}
	switch f.Status {
	case "", StatusUnpaid, StatusPartial, StatusPaid, StatusWaived, StatusCancelled:
	default:
		bad["status"] = "must be one of: unpaid partial paid waived cancelled"
	}
	return f, bad
}

// ---- fee heads

func (h *Handler) listHeads(w http.ResponseWriter, r *http.Request) {
	list, err := h.svc.ListFeeHeads(r.Context())
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, listResponse[feeHeadResponse]{Data: mapSlice(list, toFeeHeadResponse)})
}

func (h *Handler) createHead(w http.ResponseWriter, r *http.Request) {
	var req feeHeadRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	fh, err := h.svc.CreateFeeHead(r.Context(), FeeHeadInput{Name: req.Name, NameBn: req.NameBn})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toFeeHeadResponse(fh))
}

func (h *Handler) updateHead(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req feeHeadRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	fh, err := h.svc.UpdateFeeHead(r.Context(), id, FeeHeadInput{Name: req.Name, NameBn: req.NameBn})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toFeeHeadResponse(fh))
}

func (h *Handler) deleteHead(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteFeeHead(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ---- fee structures

func (h *Handler) listStructures(w http.ResponseWriter, r *http.Request) {
	bad := map[string]any{}
	year, class := qUUID(r, "academic_year_id", bad), qUUID(r, "class_id", bad)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	list, err := h.svc.ListFeeStructures(r.Context(), year, class)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, listResponse[structureResponse]{Data: mapSlice(list, toStructureResponse)})
}

func (h *Handler) createStructure(w http.ResponseWriter, r *http.Request) {
	var req createStructureRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	in := FeeStructureInput{
		ClassID: uuid.MustParse(req.ClassID), FeeHeadID: uuid.MustParse(req.FeeHeadID),
		AmountPoisha: req.AmountPoisha, Frequency: req.Frequency,
	}
	if req.AcademicYearID != nil {
		id := uuid.MustParse(*req.AcademicYearID)
		in.AcademicYearID = &id
	}
	fs, err := h.svc.CreateFeeStructure(r.Context(), in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toStructureResponse(fs))
}

func (h *Handler) updateStructure(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req updateStructureRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	fs, err := h.svc.UpdateFeeStructure(r.Context(), id, FeeStructureInput{AmountPoisha: req.AmountPoisha, Frequency: req.Frequency})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toStructureResponse(fs))
}

func (h *Handler) deleteStructure(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if err := h.svc.DeleteFeeStructure(r.Context(), id); err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// ---- invoices

func (h *Handler) generate(w http.ResponseWriter, r *http.Request) {
	var req generateRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	month, err := time.Parse("2006-01", req.Month)
	if err != nil {
		httpx.Error(w, r, errInvalid(map[string]any{"month": "must look like 2026-03"}))
		return
	}
	in := GenerateInput{Month: month, DueDay: req.DueDay}
	if req.ClassID != nil {
		id := uuid.MustParse(*req.ClassID)
		in.ClassID = &id
	}
	res, err := h.svc.GenerateInvoices(r.Context(), in)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, generateResponse{Month: res.Period.Format("2006-01"), Created: res.Created, Skipped: res.Skipped, NoFees: res.NoFees})
}

func (h *Handler) listInvoices(w http.ResponseWriter, r *http.Request) {
	f, bad := h.filter(r)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	p := httpx.ParsePage(r)
	items, total, err := h.svc.ListInvoices(r.Context(), f, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, httpx.NewList(mapSlice(items, toInvoiceResponse), p, total))
}

func (h *Handler) getInvoice(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	inv, err := h.svc.GetInvoice(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toInvoiceResponse(inv))
}

func (h *Handler) discount(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req discountRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	inv, err := h.svc.SetDiscount(r.Context(), id, req.AmountPoisha, req.Reason)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toInvoiceResponse(inv))
}

func (h *Handler) cancel(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	var req cancelRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	inv, err := h.svc.CancelInvoice(r.Context(), id, req.Reason)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toInvoiceResponse(inv))
}

// ---- payments

func (h *Handler) collect(w http.ResponseWriter, r *http.Request) {
	var req paymentRequest
	if err := httpx.Decode(w, r, &req); err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.CollectPayment(r.Context(), PaymentInput{
		InvoiceID: uuid.MustParse(req.InvoiceID), AmountPoisha: req.AmountPoisha, Method: req.Method,
		Reference: req.Reference, Notes: req.Notes,
	})
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, toPaymentResponse(p))
}

func (h *Handler) getPayment(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	p, err := h.svc.GetPayment(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, toPaymentResponse(p))
}

func (h *Handler) receipt(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	name, body, err := h.svc.ReceiptPDF(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, _ = io.Copy(w, body)
}

// ---- reports

func (h *Handler) dues(w http.ResponseWriter, r *http.Request) {
	f, bad := h.filter(r)
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	p := httpx.ParsePage(r)
	items, total, totals, err := h.svc.DueList(r.Context(), f, p)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	list := httpx.NewList(mapSlice(items, toInvoiceResponse), p, total)
	httpx.JSON(w, http.StatusOK, dueListResponse{Data: list.Data, Meta: list.Meta, Totals: dueTotalsResponse{
		Invoices: totals.Invoices, TotalPoisha: totals.TotalPoisha, DiscountPoisha: totals.DiscountPoisha,
		PaidPoisha: totals.PaidPoisha, DuePoisha: totals.DuePoisha,
	}})
}

func (h *Handler) collections(w http.ResponseWriter, r *http.Request) {
	bad := map[string]any{}
	today := h.svc.Today()
	from := qDate(r, "from", today, bad)
	to := qDate(r, "to", today, bad)
	format := r.URL.Query().Get("format")
	if format != "" && format != "json" && format != "csv" {
		bad["format"] = "must be json or csv"
	}
	if len(bad) > 0 {
		httpx.Error(w, r, errInvalid(bad))
		return
	}
	rep, err := h.svc.CollectionReport(r.Context(), from, to)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	if format == "csv" {
		writeCollectionsCSV(w, rep)
		return
	}
	out := collectionResponse{
		From: httpx.NewDate(rep.From), To: httpx.NewDate(rep.To), Count: rep.Count, AmountPoisha: rep.AmountPoisha,
		ByMethod: rep.ByMethod, ByDay: make([]collectionDayResponse, len(rep.ByDay)), Payments: mapSlice(rep.Payments, toPaymentResponse),
	}
	for i, d := range rep.ByDay {
		out.ByDay[i] = collectionDayResponse{Date: httpx.NewDate(d.Date), Count: d.Count, AmountPoisha: d.AmountPoisha}
	}
	httpx.JSON(w, http.StatusOK, out)
}

func (h *Handler) statement(w http.ResponseWriter, r *http.Request) {
	id, err := httpx.PathUUID(r, "enrollmentId")
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	st, err := h.svc.Statement(r.Context(), id)
	if err != nil {
		httpx.Error(w, r, err)
		return
	}
	httpx.JSON(w, http.StatusOK, statementResponse{
		Student: toStudentResponse(st.Student), BilledPoisha: st.BilledPoisha, DiscountPoisha: st.DiscountPoisha,
		PaidPoisha: st.PaidPoisha, DuePoisha: st.DuePoisha, Invoices: mapSlice(st.Invoices, toInvoiceResponse),
	})
}
