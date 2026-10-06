package attendance

import "math"

// Counts is how many days a student (or a section) had each status.
type Counts struct {
	Present int
	Absent  int
	Late    int
	Leave   int
}

// Add returns c + o.
func (c Counts) Add(o Counts) Counts {
	return Counts{Present: c.Present + o.Present, Absent: c.Absent + o.Absent, Late: c.Late + o.Late, Leave: c.Leave + o.Leave}
}

// Marked is the number of days with any record.
func (c Counts) Marked() int { return c.Present + c.Absent + c.Late + c.Leave }

// Inc adds one day with the given status (unknown statuses are ignored).
func (c *Counts) Inc(status string, n int) {
	switch status {
	case StatusPresent:
		c.Present += n
	case StatusAbsent:
		c.Absent += n
	case StatusLate:
		c.Late += n
	case StatusLeave:
		c.Leave += n
	}
}

// Percentage is the attendance rate used everywhere in the system:
//
//		(present + late) / (marked days - leave) * 100, rounded to 2 decimals
//
//	  - Late counts as attended (the student came to school).
//	  - Approved leave is neutral: it is removed from the denominator, so a
//	    sick child is not punished.
//	  - ok is false when there is nothing to measure (no marked days, or every
//	    marked day was leave); callers show "—" instead of 0%.
//
// It is a pure function (no DB, no clock) so it is easy to test exhaustively.
func Percentage(c Counts) (pct float64, ok bool) {
	attended := c.Present + c.Late
	countable := c.Marked() - c.Leave
	if countable <= 0 {
		return 0, false
	}
	// math.Round rounds half away from zero: 66.665 -> 66.67.
	return math.Round(float64(attended)*10000/float64(countable)) / 100, true
}
