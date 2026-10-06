package exams

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/examsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// gridContext loads and checks everything a marks grid needs: the exam, the
// exam subject, and a section of the exam's class.
func (s *service) gridContext(ctx context.Context, examID, examSubjectID, sectionID uuid.UUID) (Exam, ExamSubject, academics.Section, error) {
	exam, err := s.GetExam(ctx, examID)
	if err != nil {
		return Exam{}, ExamSubject{}, academics.Section{}, err
	}
	var subject *ExamSubject
	for i := range exam.Subjects {
		if exam.Subjects[i].ID == examSubjectID {
			subject = &exam.Subjects[i]
		}
	}
	if subject == nil {
		return Exam{}, ExamSubject{}, academics.Section{}, ErrExamSubjectNotFound
	}
	sec, err := s.academics.GetSection(ctx, sectionID)
	if err != nil {
		return Exam{}, ExamSubject{}, academics.Section{}, err
	}
	if sec.ClassID != exam.ClassID {
		return Exam{}, ExamSubject{}, academics.Section{}, errInvalid(map[string]any{"section_id": "section is not in the exam's class"})
	}
	return exam, *subject, sec, nil
}

// MarksGrid returns one subject's marks for one section (all active students
// in roll order). Teachers may view any section they're assigned to;
// Editable is true only for the subject's own teacher (or sections:all)
// while the exam is a draft.
func (s *service) MarksGrid(ctx context.Context, examID, examSubjectID, sectionID uuid.UUID) (MarksGrid, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return MarksGrid{}, err
	}
	exam, subject, sec, err := s.gridContext(ctx, examID, examSubjectID, sectionID)
	if err != nil {
		return MarksGrid{}, err
	}
	all, allowed, err := s.scope.AllowedSections(ctx)
	if err != nil {
		return MarksGrid{}, err
	}
	if !all && !contains(allowed, sectionID) {
		return MarksGrid{}, ErrSectionNotAssigned
	}
	canTeach, err := s.scope.CanTeachSubject(ctx, sectionID, subject.SubjectID)
	if err != nil {
		return MarksGrid{}, err
	}
	roster, err := s.students.ListRoster(ctx, sectionID, exam.AcademicYearID)
	if err != nil {
		return MarksGrid{}, err
	}
	rows, err := s.repo.q.ListSectionSubjectMarks(ctx, examsdb.ListSectionSubjectMarksParams{SchoolID: sid, ExamSubjectID: examSubjectID, SectionID: sectionID})
	if err != nil {
		return MarksGrid{}, wrap("list marks", err)
	}
	byEnrollment := make(map[uuid.UUID]examsdb.Mark, len(rows))
	for _, m := range rows {
		byEnrollment[m.EnrollmentID] = m
	}

	grid := MarksGrid{
		Exam: exam, Subject: subject, SectionID: sec.ID, SectionName: sec.Name,
		Editable: exam.Status == StatusDraft && canTeach && canWriteMarks(ctx), Rows: make([]MarkRow, len(roster)),
	}
	for i, st := range roster {
		row := MarkRow{EnrollmentID: st.EnrollmentID, StudentCode: st.StudentCode, FullName: st.FullName, FullNameBn: st.FullNameBn, Roll: st.Roll}
		if m, ok := byEnrollment[st.EnrollmentID]; ok {
			row.CQ, row.MCQ, row.Practical, row.IsAbsent, row.Entered = ptrInt(m.Cq), ptrInt(m.Mcq), ptrInt(m.Practical), m.IsAbsent, true
		}
		grid.Rows[i] = row
	}
	return grid, nil
}

func canWriteMarks(ctx context.Context) bool {
	p := auth.FromContext(ctx)
	return p == nil || p.Has(PermMarks)
}

// SaveMarks upserts marks for students of one section in one subject.
//
//   - Only the teacher assigned to the subject in that section (or a user
//     with sections:all) may save.
//   - Published exams are locked.
//   - Each part must be between 0 and its full marks; parts the subject
//     doesn't have must be empty.
//   - Every change is audited (CLAUDE.md rule 7) in the same transaction.
func (s *service) SaveMarks(ctx context.Context, examID, examSubjectID, sectionID uuid.UUID, rows []MarkInput) (MarksGrid, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return MarksGrid{}, err
	}
	exam, subject, _, err := s.gridContext(ctx, examID, examSubjectID, sectionID)
	if err != nil {
		return MarksGrid{}, err
	}
	if exam.Status != StatusDraft {
		return MarksGrid{}, ErrExamLocked
	}
	ok, err := s.scope.CanTeachSubject(ctx, sectionID, subject.SubjectID)
	if err != nil {
		return MarksGrid{}, err
	}
	if !ok {
		return MarksGrid{}, ErrSubjectNotAssigned
	}
	if len(rows) == 0 {
		return MarksGrid{}, errInvalid(map[string]any{"rows": "send at least one student"})
	}

	roster, err := s.students.ListRoster(ctx, sectionID, exam.AcademicYearID)
	if err != nil {
		return MarksGrid{}, err
	}
	inSection := make(map[uuid.UUID]bool, len(roster))
	for _, r := range roster {
		inSection[r.EnrollmentID] = true
	}
	seen := map[uuid.UUID]bool{}
	for i, r := range rows {
		if d := validateMarks(fmt.Sprintf("rows[%d].", i), r, subject); len(d) > 0 {
			return MarksGrid{}, errInvalid(d)
		}
		f := fmt.Sprintf("rows[%d].enrollment_id", i)
		if !inSection[r.EnrollmentID] {
			return MarksGrid{}, errInvalid(map[string]any{f: "is not an active student of this section"})
		}
		if seen[r.EnrollmentID] {
			return MarksGrid{}, errInvalid(map[string]any{f: "is listed twice"})
		}
		seen[r.EnrollmentID] = true
	}

	var actor *uuid.UUID
	if p := auth.FromContext(ctx); p != nil {
		actor = &p.UserID
	}
	err = s.repo.inTx(ctx, func(q *examsdb.Queries, tx pgx.Tx) error {
		// Re-check the status under a row lock: a publish running at the same
		// moment either finishes first (we see "published") or waits for us.
		locked, err := q.GetExamForUpdate(ctx, examsdb.GetExamForUpdateParams{ID: examID, SchoolID: sid})
		if err != nil {
			return wrap("lock exam", err)
		}
		if locked.Status != StatusDraft {
			return ErrExamLocked
		}
		existing, err := q.ListSectionSubjectMarksForUpdate(ctx, examsdb.ListSectionSubjectMarksForUpdateParams{
			SchoolID: sid, ExamSubjectID: examSubjectID, SectionID: sectionID,
		})
		if err != nil {
			return wrap("lock marks", err)
		}
		before := make(map[uuid.UUID]examsdb.Mark, len(existing))
		for _, m := range existing {
			before[m.EnrollmentID] = m
		}

		changedBefore, changedAfter := map[string]any{}, map[string]any{}
		for _, r := range rows {
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			if _, err := q.UpsertMarks(ctx, examsdb.UpsertMarksParams{
				ID: id, SchoolID: sid, ExamID: examID, ExamSubjectID: examSubjectID, EnrollmentID: r.EnrollmentID,
				SectionID: sectionID, Cq: ptrInt16(r.CQ), Mcq: ptrInt16(r.MCQ), Practical: ptrInt16(r.Practical),
				IsAbsent: r.IsAbsent, EnteredBy: actor,
			}); err != nil {
				return wrap("save marks", err)
			}
			after := markSnapshot(r.CQ, r.MCQ, r.Practical, r.IsAbsent)
			key := r.EnrollmentID.String()
			if old, had := before[r.EnrollmentID]; had {
				prev := markSnapshot(ptrInt(old.Cq), ptrInt(old.Mcq), ptrInt(old.Practical), old.IsAbsent)
				if prev != after {
					changedBefore[key], changedAfter[key] = prev, after
				}
			} else {
				changedAfter[key] = after
			}
		}
		if len(changedAfter) == 0 {
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "marks.save", Entity: "marks", EntityID: &examSubjectID,
			Before: map[string]any{"exam_id": examID, "section_id": sectionID, "marks": changedBefore},
			After:  map[string]any{"exam_id": examID, "section_id": sectionID, "marks": changedAfter},
		})
	})
	if err != nil {
		return MarksGrid{}, err
	}
	return s.MarksGrid(ctx, examID, examSubjectID, sectionID)
}

// markSnapshot is a comparable text form of one student's marks, used both
// to detect changes and as the value stored in the audit log.
func markSnapshot(cq, mcq, practical *int, absent bool) string {
	f := func(p *int) string {
		if p == nil {
			return "-"
		}
		return fmt.Sprint(*p)
	}
	return fmt.Sprintf("cq=%s mcq=%s practical=%s absent=%t", f(cq), f(mcq), f(practical), absent)
}

func validateMarks(prefix string, r MarkInput, sub ExamSubject) map[string]any {
	d := map[string]any{}
	check := func(name string, v *int, sc Scheme) {
		switch {
		case v == nil:
		case sc.Full == 0:
			d[prefix+name] = "this subject has no " + name + " part"
		case *v < 0 || *v > sc.Full:
			d[prefix+name] = fmt.Sprintf("must be between 0 and %d", sc.Full)
		}
	}
	check("cq", r.CQ, sub.CQ)
	check("mcq", r.MCQ, sub.MCQ)
	check("practical", r.Practical, sub.Practical)
	return d
}

func contains(ids []uuid.UUID, id uuid.UUID) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}
