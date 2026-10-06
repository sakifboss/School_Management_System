package gpa

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// cqmcq builds a 70/30 CQ+MCQ subject (pass 23/10), the common SSC layout.
func cqmcq(code string, cq, mcq int) Subject {
	return Subject{Code: code, CQ: Part{Obtained: cq, Full: 70, Pass: 23}, MCQ: Part{Obtained: mcq, Full: 30, Pass: 10}}
}

// written builds a single-part 100-mark subject (pass 33).
func written(code string, marks int) Subject {
	return Subject{Code: code, CQ: Part{Obtained: marks, Full: 100, Pass: 33}}
}

func TestGradeForPercent(t *testing.T) {
	tests := []struct {
		percent int
		point   int
		letter  string
	}{
		{100, 500, "A+"}, {80, 500, "A+"}, {79, 400, "A"}, {70, 400, "A"}, {69, 350, "A-"},
		{60, 350, "A-"}, {59, 300, "B"}, {50, 300, "B"}, {49, 200, "C"}, {40, 200, "C"},
		{39, 100, "D"}, {33, 100, "D"}, {32, 0, "F"}, {0, 0, "F"},
	}
	for _, tc := range tests {
		p, l := GradeForPercent(tc.percent)
		assert.Equal(t, tc.point, p, "percent %d", tc.percent)
		assert.Equal(t, tc.letter, l, "percent %d", tc.percent)
	}
}

func TestEvaluateSubject(t *testing.T) {
	tests := []struct {
		name        string
		in          Subject
		obtained    int
		point       int
		letter      string
		failedParts []string
	}{
		{"A+ on CQ+MCQ", cqmcq("101", 60, 25), 85, 500, "A+", nil},
		{"79 is A, not A+", cqmcq("101", 55, 24), 79, 400, "A", nil},
		{"exactly 33 passes with D", written("107", 33), 33, 100, "D", nil},
		{"32 fails (below the 33 pass mark)", written("107", 32), 32, 0, "F", []string{"cq"}},
		{"good total but MCQ below pass -> F", cqmcq("109", 69, 9), 78, 0, "F", []string{"mcq"}},
		{"CQ below pass -> F", cqmcq("109", 22, 30), 52, 0, "F", []string{"cq"}},
		{"both parts below pass", cqmcq("109", 10, 5), 15, 0, "F", []string{"cq", "mcq"}},
		{
			"three parts, practical fails",
			Subject{Code: "126", CQ: Part{40, 50, 17}, MCQ: Part{20, 25, 8}, Practical: Part{7, 25, 8}},
			67, 0, "F", []string{"practical"},
		},
		{
			"three parts, all pass",
			Subject{Code: "126", CQ: Part{40, 50, 17}, MCQ: Part{20, 25, 8}, Practical: Part{22, 25, 8}},
			82, 500, "A+", nil,
		},
		{"absent is F", Subject{Code: "101", Absent: true, CQ: Part{0, 70, 23}, MCQ: Part{0, 30, 10}}, 0, 0, "F", []string{"cq", "mcq"}},
		{"percentage uses the real full marks", Subject{Code: "154", CQ: Part{20, 25, 8}, MCQ: Part{20, 25, 8}}, 40, 500, "A+", nil}, // 40/50 = 80%
		{"floored percentage", Subject{Code: "x", CQ: Part{Obtained: 47, Full: 59, Pass: 0}}, 47, 400, "A", nil},                     // 79.66% -> 79
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := EvaluateSubject(tc.in)
			assert.Equal(t, tc.obtained, r.Obtained)
			assert.Equal(t, tc.point, r.GradePoint)
			assert.Equal(t, tc.letter, r.Letter)
			assert.Equal(t, tc.letter == "F", r.Failed)
			assert.Equal(t, tc.failedParts, r.FailedParts)
		})
	}
}

func TestEvaluate(t *testing.T) {
	tests := []struct {
		name     string
		subjects []Subject
		gpa      int
		letter   string
		passed   bool
		failed   int
	}{
		{
			name:     "all A+ is 5.00",
			subjects: []Subject{written("a", 90), written("b", 85), written("c", 80)},
			gpa:      500, letter: "A+", passed: true,
		},
		{
			name:     "average rounds to 2 decimals (4.83)",
			subjects: []Subject{written("a", 90), written("b", 85), written("c", 80), written("d", 90), written("e", 90), written("f", 75)},
			gpa:      483, letter: "A", passed: true, // (5*5 + 4) / 6 = 4.8333
		},
		{
			name:     "two subjects average (4.00)",
			subjects: []Subject{written("a", 90), written("b", 55)},
			gpa:      400, letter: "A", passed: true, // (5.00 + 3.00) / 2 = 4.00
		},
		{
			name:     "x.xx5 rounds up",
			subjects: []Subject{written("a", 75), written("b", 65), written("c", 65), written("d", 65), written("e", 65), written("f", 65), written("g", 65), written("h", 65)},
			gpa:      356, letter: "A-", passed: true, // (4.00 + 7*3.50) / 8 = 3.5625 -> 3.56
		},
		{
			name:     "any compulsory F makes GPA 0.00",
			subjects: []Subject{written("a", 95), written("b", 95), written("c", 20)},
			gpa:      0, letter: "F", passed: false, failed: 1,
		},
		{
			name:     "part-wise fail in a compulsory subject fails the student",
			subjects: []Subject{written("a", 95), cqmcq("b", 69, 5)},
			gpa:      0, letter: "F", passed: false, failed: 1,
		},
		{
			name:     "absent in a compulsory subject fails",
			subjects: []Subject{written("a", 95), {Code: "b", Absent: true, CQ: Part{0, 100, 33}}},
			gpa:      0, letter: "F", passed: false, failed: 1,
		},
		{
			name: "optional subject adds only the points above 2.00",
			subjects: []Subject{
				written("a", 75), written("b", 75), written("c", 75), written("d", 75), // 4.00 each
				{Code: "opt", Optional: true, CQ: Part{90, 100, 33}}, // 5.00 -> +3.00
			},
			gpa: 475, letter: "A", passed: true, // (16.00 + 3.00) / 4 = 4.75
		},
		{
			name: "optional at or below 2.00 adds nothing",
			subjects: []Subject{
				written("a", 75), written("b", 75),
				{Code: "opt", Optional: true, CQ: Part{45, 100, 33}}, // C = 2.00
			},
			gpa: 400, letter: "A", passed: true,
		},
		{
			name: "failing the optional subject does not fail the student",
			subjects: []Subject{
				written("a", 75), written("b", 75),
				{Code: "opt", Optional: true, CQ: Part{10, 100, 33}},
			},
			gpa: 400, letter: "A", passed: true,
		},
		{
			name: "GPA is capped at 5.00",
			subjects: []Subject{
				written("a", 95), written("b", 95),
				{Code: "opt", Optional: true, CQ: Part{95, 100, 33}},
			},
			gpa: 500, letter: "A+", passed: true, // (10 + 3) / 2 = 6.50 -> capped
		},
		{
			name: "optional bonus can't rescue a compulsory F",
			subjects: []Subject{
				written("a", 95), written("b", 10),
				{Code: "opt", Optional: true, CQ: Part{95, 100, 33}},
			},
			gpa: 0, letter: "F", passed: false, failed: 1,
		},
		{
			name:     "two compulsory fails are both counted",
			subjects: []Subject{written("a", 10), written("b", 10), written("c", 90)},
			gpa:      0, letter: "F", passed: false, failed: 2,
		},
		{
			name:     "only optional subjects -> no GPA",
			subjects: []Subject{{Code: "opt", Optional: true, CQ: Part{90, 100, 33}}},
			gpa:      0, letter: "F", passed: false,
		},
		{
			name:     "no subjects",
			subjects: nil,
			gpa:      0, letter: "F", passed: false,
		},
		{
			name:     "D average",
			subjects: []Subject{written("a", 35), written("b", 34)},
			gpa:      100, letter: "D", passed: true,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r := Evaluate(tc.subjects)
			assert.Equal(t, tc.gpa, r.GPA, "gpa %s", GPAString(r.GPA))
			assert.Equal(t, tc.letter, r.Letter)
			assert.Equal(t, tc.passed, r.Passed)
			assert.Equal(t, tc.failed, r.FailedSubjects)
		})
	}
}

func TestTotalsIncludeOptional(t *testing.T) {
	r := Evaluate([]Subject{written("a", 80), {Code: "opt", Optional: true, CQ: Part{50, 100, 33}}})
	assert.Equal(t, 130, r.TotalObtained)
	assert.Equal(t, 200, r.TotalFull)
}

func TestLetterForGPA(t *testing.T) {
	cases := map[int]string{500: "A+", 499: "A", 400: "A", 399: "A-", 350: "A-", 349: "B", 300: "B", 299: "C", 200: "C", 199: "D", 100: "D", 99: "F", 0: "F"}
	for gpa, want := range cases {
		assert.Equal(t, want, LetterForGPA(gpa), "gpa %s", GPAString(gpa))
	}
}

func TestGPAString(t *testing.T) {
	assert.Equal(t, "5.00", GPAString(500))
	assert.Equal(t, "4.83", GPAString(483))
	assert.Equal(t, "0.00", GPAString(0))
	assert.Equal(t, "3.05", GPAString(305))
}

func TestRoundDiv(t *testing.T) {
	assert.Equal(t, 483, roundDiv(2900, 6)) // 483.33
	assert.Equal(t, 357, roundDiv(2855, 8)) // 356.875
	assert.Equal(t, 3, roundDiv(5, 2))      // 2.5 -> 3 (half up)
	assert.Equal(t, 2, roundDiv(4, 2))
}
