package fees

import (
	"bytes"
	"encoding/csv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTakaPlain(t *testing.T) {
	for poisha, want := range map[int64]string{
		0:         "0.00",
		5:         "0.05",
		150050:    "1500.50",
		120000:    "1200.00",
		123456789: "1234567.89",
		-2550:     "-25.50",
	} {
		assert.Equal(t, want, takaPlain(poisha), "poisha %d", poisha)
	}
}

func TestCollectionsCSV(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2026, 3, d, 0, 0, 0, 0, time.UTC) }
	rep := CollectionReport{
		From: day(1), To: day(31), Count: 2, AmountPoisha: 330000,
		Payments: []Payment{
			{
				ReceiptNo: "RCP-2026-000001", InvoiceNo: "INV-202603-0001", AmountPoisha: 210000, Method: "cash",
				// 04:30 UTC is 10:30 in Dhaka.
				PaidAt:  time.Date(2026, 3, 5, 4, 30, 0, 0, time.UTC),
				Student: Student{StudentCode: "20260002", FullName: "Ayesha Siddika", FullNameBn: "আয়েশা সিদ্দিকা", ClassName: "Class 6", SectionName: "A", Roll: 2},
			},
			{
				ReceiptNo: "RCP-2026-000002", InvoiceNo: "INV-202603-0002", AmountPoisha: 120000, Method: "bank", Reference: "DBBL, 778",
				PaidAt:  time.Date(2026, 3, 9, 18, 15, 0, 0, time.UTC), // already the 10th in Dhaka
				Student: Student{StudentCode: "20260001", FullName: "Rafiq Islam", ClassName: "Class 6", SectionName: "A", Roll: 1},
			},
		},
	}
	assert.Equal(t, "collections-2026-03-01-to-2026-03-31.csv", collectionsFilename(rep))
	assert.Equal(t, "collections-2026-03-01.csv", collectionsFilename(CollectionReport{From: day(1), To: day(1)}))

	var buf bytes.Buffer
	require.NoError(t, encodeCollectionsCSV(&buf, rep))
	body := buf.String()
	require.True(t, strings.HasPrefix(body, "\xEF\xBB\xBF"), "UTF-8 BOM for Excel")

	rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(body, "\xEF\xBB\xBF"))).ReadAll()
	require.NoError(t, err)
	require.Len(t, rows, 4) // header, 2 payments, total
	assert.Equal(t, "amount_taka", rows[0][11])
	assert.Equal(t, []string{
		"RCP-2026-000001", "2026-03-05 10:30", "20260002", "Ayesha Siddika", "আয়েশা সিদ্দিকা", "Class 6", "A", "2",
		"INV-202603-0001", "cash", "", "2100.00",
	}, rows[1])
	assert.Equal(t, "2026-03-10 00:15", rows[2][1])
	assert.Equal(t, "DBBL, 778", rows[2][10], "commas are quoted, not split")
	assert.Equal(t, []string{"TOTAL", "", "", "payments: 2", "", "", "", "", "", "", "", "3300.00"}, rows[3])
}
