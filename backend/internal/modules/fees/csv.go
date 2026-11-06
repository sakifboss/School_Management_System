package fees

import (
	"encoding/csv"
	"io"
	"mime"
	"net/http"
	"strconv"
)

// collectionsFilename names the CSV after its range:
// "collections-2026-03-01-to-2026-03-31.csv", or one date for a single day.
func collectionsFilename(rep CollectionReport) string {
	from, to := rep.From.Format("2006-01-02"), rep.To.Format("2006-01-02")
	if from == to {
		return "collections-" + from + ".csv"
	}
	return "collections-" + from + "-to-" + to + ".csv"
}

// takaPlain formats poisha as a plain decimal taka amount for spreadsheets:
// 150050 -> "1500.50" (no grouping and no ৳, so Excel reads it as a number).
// Integer arithmetic only, like the rest of the money code.
func takaPlain(poisha int64) string {
	sign := ""
	if poisha < 0 {
		sign, poisha = "-", -poisha
	}
	frac := poisha % 100
	pad := ""
	if frac < 10 {
		pad = "0"
	}
	return sign + strconv.FormatInt(poisha/100, 10) + "." + pad + strconv.FormatInt(frac, 10)
}

// writeCollectionsCSV writes the collection report as a CSV that opens
// correctly in Excel: a UTF-8 BOM first (so Bangla names show properly),
// one row per payment in Dhaka time, then a TOTAL row.
func writeCollectionsCSV(w http.ResponseWriter, rep CollectionReport) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": collectionsFilename(rep)}))
	_ = encodeCollectionsCSV(w, rep)
}

// encodeCollectionsCSV is the body of the CSV, separate from the HTTP
// headers so tests can check it on any io.Writer.
func encodeCollectionsCSV(out io.Writer, rep CollectionReport) error {
	if _, err := out.Write([]byte("\xEF\xBB\xBF")); err != nil {
		return err
	}
	cw := csv.NewWriter(out)
	_ = cw.Write([]string{
		"receipt_no", "paid_at", "student_code", "name", "name_bn", "class", "section", "roll",
		"invoice_no", "method", "reference", "amount_taka",
	})
	for _, p := range rep.Payments {
		_ = cw.Write([]string{
			p.ReceiptNo, p.PaidAt.In(dhaka).Format("2006-01-02 15:04"), p.Student.StudentCode,
			p.Student.FullName, p.Student.FullNameBn, p.Student.ClassName, p.Student.SectionName,
			strconv.Itoa(p.Student.Roll), p.InvoiceNo, p.Method, p.Reference, takaPlain(p.AmountPoisha),
		})
	}
	_ = cw.Write([]string{"TOTAL", "", "", "payments: " + strconv.Itoa(rep.Count), "", "", "", "", "", "", "", takaPlain(rep.AmountPoisha)})
	// Flush pushes the buffered rows out; Error reports any write failure.
	cw.Flush()
	return cw.Error()
}
