package fees

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestStatusFor(t *testing.T) {
	tests := []struct {
		name                  string
		total, discount, paid int64
		cancelled             bool
		want                  string
	}{
		{"nothing paid", 650000, 0, 0, false, StatusUnpaid},
		{"part paid", 650000, 0, 200000, false, StatusPartial},
		{"fully paid", 650000, 0, 650000, false, StatusPaid},
		{"discount then paid the rest", 650000, 150000, 500000, false, StatusPaid},
		{"part discount, nothing paid", 650000, 150000, 0, false, StatusUnpaid},
		{"fully waived", 650000, 650000, 0, false, StatusWaived},
		{"discount and part payment", 650000, 150000, 100000, false, StatusPartial},
		{"cancelled wins", 650000, 0, 0, true, StatusCancelled},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, statusFor(tc.total, tc.discount, tc.paid, tc.cancelled))
		})
	}
}
