package money

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFormatTaka(t *testing.T) {
	tests := []struct {
		poisha int64
		want   string
	}{
		{0, "0.00"},
		{5, "0.05"},
		{50, "0.50"},
		{100, "1.00"},
		{150000, "1,500.00"},
		{9999999, "99,999.99"},
		{10000000, "1,00,000.00"},
		{123456750, "12,34,567.50"},
		{1000000000, "1,00,00,000.00"},
		{-150050, "-1,500.50"},
	}
	for _, tc := range tests {
		assert.Equal(t, tc.want, FormatTaka(tc.poisha), "poisha %d", tc.poisha)
	}
	assert.Equal(t, "৳1,500.00", FormatTakaSymbol(150000))
	assert.Equal(t, "-৳0.50", FormatTakaSymbol(-50))
}
