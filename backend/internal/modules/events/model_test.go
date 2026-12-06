package events

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestNormalize(t *testing.T) {
	d := func(s string) time.Time {
		v, err := time.Parse(time.DateOnly, s)
		if err != nil {
			panic(err)
		}
		return v
	}
	m := func(v int) *int { return &v }

	t.Run("defaults", func(t *testing.T) {
		in := Input{Title: "  Sports day ", StartDate: d("2026-03-20"), AudienceRoles: []string{"teacher", "guardian", "teacher"}}
		assert.Empty(t, normalize(&in))
		assert.Equal(t, "Sports day", in.Title)
		assert.Equal(t, "other", in.Category)
		assert.Equal(t, in.StartDate, in.EndDate, "a one-day event")
		assert.Equal(t, []string{"guardian", "teacher"}, in.AudienceRoles, "deduplicated and sorted")
	})

	t.Run("nil roles become an empty list", func(t *testing.T) {
		in := Input{Title: "x", StartDate: d("2026-03-20")}
		normalize(&in)
		assert.NotNil(t, in.AudienceRoles)
	})

	cases := []struct {
		name  string
		in    Input
		field string
	}{
		{"title required", Input{StartDate: d("2026-03-20")}, "title"},
		{"start date required", Input{Title: "x"}, "start_date"},
		{"end before start", Input{Title: "x", StartDate: d("2026-03-20"), EndDate: d("2026-03-19")}, "end_date"},
		{"too long", Input{Title: "x", StartDate: d("2026-01-01"), EndDate: d("2027-02-01")}, "end_date"},
		{"bad category", Input{Title: "x", StartDate: d("2026-03-20"), Category: "party"}, "category"},
		{"bad role", Input{Title: "x", StartDate: d("2026-03-20"), AudienceRoles: []string{"boss"}}, "audience_roles"},
		{"only a start time", Input{Title: "x", StartDate: d("2026-03-20"), StartMinute: m(600)}, "end_time"},
		{"end time before start time", Input{Title: "x", StartDate: d("2026-03-20"), StartMinute: m(600), EndMinute: m(540)}, "end_time"},
		{"start time out of range", Input{Title: "x", StartDate: d("2026-03-20"), StartMinute: m(-1), EndMinute: m(60)}, "start_time"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			assert.Contains(t, normalize(&c.in), c.field)
		})
	}

	t.Run("an overnight event may end earlier in the day", func(t *testing.T) {
		in := Input{Title: "Camp", StartDate: d("2026-03-20"), EndDate: d("2026-03-21"), StartMinute: m(18 * 60), EndMinute: m(9 * 60)}
		assert.Empty(t, normalize(&in))
	})
}

func TestParseClock(t *testing.T) {
	assert.Equal(t, 0, parseClock("00:00"))
	assert.Equal(t, 10*60+30, parseClock("10:30"))
	assert.Equal(t, 1440, parseClock("24:00"))
	for _, bad := range []string{"", "10", "10:3", "25:00", "10:60", "24:01", "ten:00"} {
		assert.Equal(t, -1, parseClock(bad), bad)
	}
}
