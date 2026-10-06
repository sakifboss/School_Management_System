// Package gpa implements the Bangladesh 5.00-scale grading rules as pure
// functions: no database, no clock, no I/O. Everything else in the exams
// module calls Evaluate; nothing computes grades on its own.
//
// Grade points are kept in HUNDREDTHS (5.00 -> 500) so GPA arithmetic is
// exact integer math and rounding happens in exactly one place.
//
// Rules:
//   - A subject's percentage is total obtained / total full marks * 100.
//     A+ 80-100 = 5.00, A 70-79 = 4.00, A- 60-69 = 3.50, B 50-59 = 3.00,
//     C 40-49 = 2.00, D 33-39 = 1.00, F 0-32 = 0.00.
//   - Part-wise pass: if a part (CQ, MCQ, practical) has full marks, the
//     student must reach its pass marks; failing any part makes the subject F
//     whatever the total. Being absent makes the subject F.
//   - GPA = average grade point of the COMPULSORY subjects.
//   - Optional (4th) subject: only the grade point ABOVE 2.00 is added to the
//     compulsory sum before dividing; failing it never fails the student.
//     The GPA is capped at 5.00.
//   - Any compulsory subject F -> GPA 0.00 (grade F).
//   - GPA is rounded to 2 decimals, half up.
package gpa

import "fmt"

// Part is one examinable part of a subject. Full == 0 means the subject has
// no such part. Obtained is ignored for parts with Full == 0.
type Part struct {
	Obtained int
	Full     int
	Pass     int
}

// Subject is one subject's marks for a student.
type Subject struct {
	Code      string
	Name      string
	Optional  bool // the 4th subject
	Absent    bool
	CQ        Part
	MCQ       Part
	Practical Part
}

// SubjectResult is the graded subject.
type SubjectResult struct {
	Code       string
	Name       string
	Optional   bool
	Absent     bool
	Obtained   int
	Full       int
	GradePoint int    // hundredths: 500 = 5.00
	Letter     string // A+, A, A-, B, C, D, F
	Failed     bool
	// FailedParts lists the parts below their pass marks ("cq", "mcq", "practical").
	FailedParts []string
}

// Result is a student's whole exam result.
type Result struct {
	Subjects       []SubjectResult
	TotalObtained  int
	TotalFull      int
	GPA            int    // hundredths, 0..500
	Letter         string // overall grade from the GPA
	Passed         bool
	FailedSubjects int // compulsory subjects failed
}

// GPAString formats hundredths as "4.83".
func GPAString(x100 int) string { return fmt.Sprintf("%d.%02d", x100/100, x100%100) }

// gradeBands is the official scale, highest first.
var gradeBands = []struct {
	minPercent int
	point      int
	letter     string
}{
	{80, 500, "A+"},
	{70, 400, "A"},
	{60, 350, "A-"},
	{50, 300, "B"},
	{40, 200, "C"},
	{33, 100, "D"},
	{0, 0, "F"},
}

// GradeForPercent maps a whole-number percentage to (grade point, letter).
// Percentages are floored first: 79.9% is 79 -> A, never A+.
func GradeForPercent(percent int) (int, string) {
	for _, b := range gradeBands {
		if percent >= b.minPercent {
			return b.point, b.letter
		}
	}
	return 0, "F"
}

// LetterForGPA maps a GPA (hundredths) to the overall letter grade.
func LetterForGPA(x100 int) string {
	switch {
	case x100 >= 500:
		return "A+"
	case x100 >= 400:
		return "A"
	case x100 >= 350:
		return "A-"
	case x100 >= 300:
		return "B"
	case x100 >= 200:
		return "C"
	case x100 >= 100:
		return "D"
	default:
		return "F"
	}
}

// EvaluateSubject grades one subject.
func EvaluateSubject(s Subject) SubjectResult {
	r := SubjectResult{Code: s.Code, Name: s.Name, Optional: s.Optional, Absent: s.Absent}
	parts := []struct {
		name string
		p    Part
	}{{"cq", s.CQ}, {"mcq", s.MCQ}, {"practical", s.Practical}}
	for _, part := range parts {
		if part.p.Full <= 0 {
			continue
		}
		r.Full += part.p.Full
		r.Obtained += part.p.Obtained
		if part.p.Obtained < part.p.Pass {
			r.FailedParts = append(r.FailedParts, part.name)
		}
	}

	if s.Absent || r.Full == 0 {
		r.GradePoint, r.Letter, r.Failed = 0, "F", true
		return r
	}
	// Integer percentage, floored (multiply first to keep precision).
	percent := r.Obtained * 100 / r.Full
	r.GradePoint, r.Letter = GradeForPercent(percent)
	if len(r.FailedParts) > 0 {
		r.GradePoint, r.Letter = 0, "F"
	}
	r.Failed = r.Letter == "F"
	return r
}

// Evaluate grades every subject and computes the GPA.
func Evaluate(subjects []Subject) Result {
	res := Result{Subjects: make([]SubjectResult, len(subjects))}
	var compulsorySum, compulsoryCount, optionalBonus int
	for i, s := range subjects {
		sr := EvaluateSubject(s)
		res.Subjects[i] = sr
		res.TotalObtained += sr.Obtained
		res.TotalFull += sr.Full
		if sr.Optional {
			// Only the part above 2.00 counts; at most one optional subject
			// is expected, but if several are sent each adds its bonus.
			if sr.GradePoint > 200 {
				optionalBonus += sr.GradePoint - 200
			}
			continue
		}
		compulsoryCount++
		compulsorySum += sr.GradePoint
		if sr.Failed {
			res.FailedSubjects++
		}
	}

	if compulsoryCount == 0 || res.FailedSubjects > 0 {
		res.GPA, res.Letter, res.Passed = 0, "F", false
		return res
	}
	res.GPA = min(roundDiv(compulsorySum+optionalBonus, compulsoryCount), 500)
	res.Letter = LetterForGPA(res.GPA)
	res.Passed = true
	return res
}

// roundDiv returns a/b rounded half up, for non-negative a and positive b.
// (2a + b) / 2b is integer arithmetic for floor(a/b + 0.5).
func roundDiv(a, b int) int { return (2*a + b) / (2 * b) }
