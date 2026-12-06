package exams

import (
	"context"
	"slices"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/examsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// MarksProgress is how far marks entry has got for one subject of an exam
// in one section: Entered of Expected students have complete marks (or are
// marked absent). It uses the same rule as Publish, so "0 left" here means
// publishing won't stop on this subject and section.
type MarksProgress struct {
	ExamSubjectID uuid.UUID
	SubjectID     uuid.UUID
	SectionID     uuid.UUID
	Expected      int // students who sit the subject (optional subject: those with a row)
	Entered       int
}

// Left is the number of students still without complete marks.
func (p MarksProgress) Left() int { return p.Expected - p.Entered }

// MarksProgress counts entered marks per subject and section of an exam.
// sectionIDs limits the sections (nil = every section of the class), so a
// teacher's dashboard only loads its own rosters.
func (s *service) MarksProgress(ctx context.Context, examID uuid.UUID, sectionIDs []uuid.UUID) ([]MarksProgress, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	exam, err := s.GetExam(ctx, examID)
	if err != nil {
		return nil, err
	}
	class, err := s.academics.GetClass(ctx, exam.ClassID)
	if err != nil {
		return nil, err
	}
	marks, err := s.repo.q.ListExamMarks(ctx, examsdb.ListExamMarksParams{SchoolID: sid, ExamID: examID})
	if err != nil {
		return nil, wrap("list marks", err)
	}
	type key struct{ enrollment, examSubject uuid.UUID }
	byKey := make(map[key]examsdb.Mark, len(marks))
	for _, m := range marks {
		byKey[key{m.EnrollmentID, m.ExamSubjectID}] = m
	}

	out := []MarksProgress{}
	for _, sec := range class.Sections {
		if sectionIDs != nil && !slices.Contains(sectionIDs, sec.ID) {
			continue
		}
		roster, err := s.students.ListRoster(ctx, sec.ID, exam.AcademicYearID)
		if err != nil {
			return nil, err
		}
		for _, es := range exam.Subjects {
			p := MarksProgress{ExamSubjectID: es.ID, SubjectID: es.SubjectID, SectionID: sec.ID}
			for _, st := range roster {
				m, ok := byKey[key{st.EnrollmentID, es.ID}]
				if es.IsOptional && !ok {
					continue // doesn't take the optional subject
				}
				p.Expected++
				if ok && (m.IsAbsent || complete(m, es)) {
					p.Entered++
				}
			}
			out = append(out, p)
		}
	}
	return out, nil
}
