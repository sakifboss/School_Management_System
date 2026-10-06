package attendance

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestPercentage(t *testing.T) {
	tests := []struct {
		name   string
		in     Counts
		want   float64
		wantOK bool
	}{
		{"no records", Counts{}, 0, false},
		{"only leave", Counts{Leave: 3}, 0, false},
		{"all present", Counts{Present: 22}, 100, true},
		{"all absent", Counts{Absent: 5}, 0, true},
		{"late counts as attended", Counts{Present: 8, Late: 2}, 100, true},
		{"leave is excluded from the denominator", Counts{Present: 18, Leave: 2}, 100, true},
		{"mixed month", Counts{Present: 15, Absent: 3, Late: 2, Leave: 2}, 85, true}, // 17/20
		{"rounds to 2 decimals", Counts{Present: 2, Absent: 1}, 66.67, true},         // 66.666...
		{"rounds down too", Counts{Present: 1, Absent: 2}, 33.33, true},              // 33.333...
		{"one of seven", Counts{Present: 1, Absent: 6}, 14.29, true},                 // 14.2857
		{"half away from zero", Counts{Present: 1, Absent: 7}, 12.5, true},
		{"single late day", Counts{Late: 1}, 100, true},
		{"leave plus one absent", Counts{Absent: 1, Leave: 9}, 0, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := Percentage(tc.in)
			assert.Equal(t, tc.wantOK, ok)
			assert.InDelta(t, tc.want, got, 1e-9)
		})
	}
}

func TestCounts(t *testing.T) {
	var c Counts
	for _, s := range []string{StatusPresent, StatusPresent, StatusLate, StatusAbsent, StatusLeave, "bogus"} {
		c.Inc(s, 1)
	}
	assert.Equal(t, Counts{Present: 2, Absent: 1, Late: 1, Leave: 1}, c)
	assert.Equal(t, 5, c.Marked())
	assert.Equal(t, Counts{Present: 4, Absent: 2, Late: 2, Leave: 2}, c.Add(c))
}
