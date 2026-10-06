package exams

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/examsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/gpa"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// MarksheetSubject is one graded subject on a marksheet. It is also the JSON
// stored in results.subjects, so field names are part of the stored format.
type MarksheetSubject struct {
	SubjectID     uuid.UUID `json:"subject_id"`
	Code          string    `json:"code"`
	Name          string    `json:"name"`
	NameBn        string    `json:"name_bn"`
	Optional      bool      `json:"optional"`
	Absent        bool      `json:"absent"`
	CQ            *int      `json:"cq"`
	MCQ           *int      `json:"mcq"`
	Practical     *int      `json:"practical"`
	CQFull        int       `json:"cq_full"`
	MCQFull       int       `json:"mcq_full"`
	PracticalFull int       `json:"practical_full"`
	Obtained      int       `json:"obtained"`
	Full          int       `json:"full"`
	GradePoint    int       `json:"grade_point_x100"`
	Letter        string    `json:"letter"`
	Failed        bool      `json:"failed"`
	FailedParts   []string  `json:"failed_parts"`
}

// PublishSummary is returned by Publish.
type PublishSummary struct {
	Exam     Exam
	Students int
	Passed   int
	Failed   int
}

// ResultRow is one line of a merit list.
type ResultRow struct {
	EnrollmentID   uuid.UUID
	StudentCode    string
	FullName       string
	FullNameBn     string
	Roll           int
	TotalMarks     int
	FullMarks      int
	GPA            int // hundredths
	Letter         string
	Passed         bool
	FailedSubjects int
	MeritPosition  *int
}

// SectionResults is a section's merit list.
type SectionResults struct {
	Exam        Exam
	SectionID   uuid.UUID
	SectionName string
	Rows        []ResultRow // in merit order
	Passed      int
	Failed      int
	GoldenAPlus int // GPA 5.00
}

// Marksheet is one student's published result.
type Marksheet struct {
	Exam           Exam
	School         SchoolInfo
	EnrollmentID   uuid.UUID
	StudentCode    string
	FullName       string
	FullNameBn     string
	Roll           int
	ClassName      string
	SectionName    string
	Subjects       []MarksheetSubject
	TotalMarks     int
	FullMarks      int
	GPA            int
	Letter         string
	Passed         bool
	FailedSubjects int
	MeritPosition  *int
	SectionSize    int
}

// ResultSummary is one published exam on a student's profile.
type ResultSummary struct {
	ExamID        uuid.UUID
	ExamName      string
	PublishedAt   *time.Time
	TotalMarks    int
	FullMarks     int
	GPA           int
	Letter        string
	Passed        bool
	MeritPosition *int
}

// ------------------------------------------------------------- publishing

type computed struct {
	enrollmentID uuid.UUID
	sectionID    uuid.UUID
	res          gpa.Result
	subjects     []MarksheetSubject
}

// Publish computes every student's result with the GPA engine, ranks each
// section, stores the results and locks marks — all in one transaction.
//
// Missing marks (a compulsory subject with no entry, or a part left empty)
// block publishing unless allowMissing is true, in which case they count as
// absent (F). An optional subject with no entry means the student doesn't
// take one.
func (s *service) Publish(ctx context.Context, examID uuid.UUID, allowMissing bool) (PublishSummary, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return PublishSummary{}, err
	}
	exam, err := s.GetExam(ctx, examID)
	if err != nil {
		return PublishSummary{}, err
	}
	if exam.Status != StatusDraft {
		return PublishSummary{}, ErrAlreadyPublished
	}
	class, err := s.academics.GetClass(ctx, exam.ClassID)
	if err != nil {
		return PublishSummary{}, err
	}
	// Rosters come from the students module (outside our transaction).
	rosters := map[uuid.UUID][]students.RosterEntry{}
	for _, sec := range class.Sections {
		if rosters[sec.ID], err = s.students.ListRoster(ctx, sec.ID, exam.AcademicYearID); err != nil {
			return PublishSummary{}, err
		}
	}

	var summary PublishSummary
	err = s.repo.inTx(ctx, func(q *examsdb.Queries, tx pgx.Tx) error {
		locked, err := q.GetExamForUpdate(ctx, examsdb.GetExamForUpdateParams{ID: examID, SchoolID: sid})
		if err != nil {
			return wrap("lock exam", err)
		}
		if locked.Status != StatusDraft {
			return ErrAlreadyPublished
		}
		marks, err := q.ListExamMarks(ctx, examsdb.ListExamMarksParams{SchoolID: sid, ExamID: examID})
		if err != nil {
			return wrap("list marks", err)
		}
		type key struct{ enrollment, examSubject uuid.UUID }
		byKey := make(map[key]examsdb.Mark, len(marks))
		for _, m := range marks {
			byKey[key{m.EnrollmentID, m.ExamSubjectID}] = m
		}

		var all []computed
		missing := map[string]int{}
		for _, sec := range class.Sections {
			for _, st := range rosters[sec.ID] {
				var inputs []gpa.Subject
				var subs []MarksheetSubject
				for _, es := range exam.Subjects {
					m, ok := byKey[key{st.EnrollmentID, es.ID}]
					if es.IsOptional && !ok {
						continue // this student doesn't take the optional subject
					}
					absent := ok && m.IsAbsent
					if !ok || (!absent && !complete(m, es)) {
						missing[es.Code]++
						absent = true // only used when allowMissing
					}
					in := gpa.Subject{
						Code: es.Code, Name: es.Name, Optional: es.IsOptional, Absent: absent,
						CQ:        gpa.Part{Obtained: val(m.Cq), Full: es.CQ.Full, Pass: es.CQ.Pass},
						MCQ:       gpa.Part{Obtained: val(m.Mcq), Full: es.MCQ.Full, Pass: es.MCQ.Pass},
						Practical: gpa.Part{Obtained: val(m.Practical), Full: es.Practical.Full, Pass: es.Practical.Pass},
					}
					inputs = append(inputs, in)
					subs = append(subs, MarksheetSubject{
						SubjectID: es.SubjectID, Code: es.Code, Name: es.Name, NameBn: es.NameBn, Optional: es.IsOptional,
						Absent: absent, CQ: ptrInt(m.Cq), MCQ: ptrInt(m.Mcq), Practical: ptrInt(m.Practical),
						CQFull: es.CQ.Full, MCQFull: es.MCQ.Full, PracticalFull: es.Practical.Full,
					})
				}
				res := gpa.Evaluate(inputs)
				for i, sr := range res.Subjects {
					subs[i].Obtained, subs[i].Full, subs[i].GradePoint = sr.Obtained, sr.Full, sr.GradePoint
					subs[i].Letter, subs[i].Failed, subs[i].FailedParts = sr.Letter, sr.Failed, sr.FailedParts
					if subs[i].FailedParts == nil {
						subs[i].FailedParts = []string{}
					}
				}
				all = append(all, computed{enrollmentID: st.EnrollmentID, sectionID: sec.ID, res: res, subjects: subs})
			}
		}

		if len(missing) > 0 && !allowMissing {
			total := 0
			for _, n := range missing {
				total += n
			}
			return httpx.NewError(409, "marks_missing", fmt.Sprintf("%d marks are not entered yet; enter them or publish with allow_missing", total)).
				WithDetails(map[string]any{"missing_by_subject": missing, "missing_total": total})
		}

		positions := meritBySection(all)
		if err := q.DeleteExamResults(ctx, examsdb.DeleteExamResultsParams{ExamID: examID, SchoolID: sid}); err != nil {
			return wrap("clear results", err)
		}
		for i, c := range all {
			subjectsJSON, err := json.Marshal(c.subjects)
			if err != nil {
				return err
			}
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			pos := int32(positions[i])
			if err := q.InsertResult(ctx, examsdb.InsertResultParams{
				ID: id, SchoolID: sid, ExamID: examID, EnrollmentID: c.enrollmentID, SectionID: c.sectionID,
				TotalMarks: int32(c.res.TotalObtained), FullMarks: int32(c.res.TotalFull), GpaX100: int16(c.res.GPA),
				LetterGrade: c.res.Letter, IsPass: c.res.Passed, FailedSubjects: int16(c.res.FailedSubjects),
				MeritPosition: &pos, Subjects: subjectsJSON,
			}); err != nil {
				return wrap("save result", err)
			}
			summary.Students++
			if c.res.Passed {
				summary.Passed++
			} else {
				summary.Failed++
			}
		}

		var publisher *uuid.UUID
		if p := auth.FromContext(ctx); p != nil {
			publisher = &p.UserID
		}
		if _, err := q.SetExamPublished(ctx, examsdb.SetExamPublishedParams{ID: examID, SchoolID: sid, PublishedBy: publisher}); err != nil {
			return wrap("publish exam", err)
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "exam.publish", Entity: "exam", EntityID: &examID,
			After: map[string]any{"students": summary.Students, "passed": summary.Passed, "failed": summary.Failed, "allow_missing": allowMissing},
		})
	})
	if err != nil {
		return PublishSummary{}, err
	}
	summary.Exam, err = s.GetExam(ctx, examID)
	return summary, err
}

// complete reports whether every part the subject has was entered.
func complete(m examsdb.Mark, es ExamSubject) bool {
	return (es.CQ.Full == 0 || m.Cq != nil) && (es.MCQ.Full == 0 || m.Mcq != nil) && (es.Practical.Full == 0 || m.Practical != nil)
}

func val(p *int16) int {
	if p == nil {
		return 0
	}
	return int(*p)
}

// meritBySection returns each result's position within its section.
func meritBySection(all []computed) []int {
	bySection := map[uuid.UUID][]int{}
	for i, c := range all {
		bySection[c.sectionID] = append(bySection[c.sectionID], i)
	}
	pos := make([]int, len(all))
	for _, idx := range bySection {
		keys := make([]MeritKey, len(idx))
		for j, i := range idx {
			keys[j] = MeritKey{Passed: all[i].res.Passed, GPA: all[i].res.GPA, Total: all[i].res.TotalObtained}
		}
		for j, p := range RankMerit(keys) {
			pos[idx[j]] = p
		}
	}
	return pos
}

// MeritKey is what decides merit order.
type MeritKey struct {
	Passed bool
	GPA    int
	Total  int
}

// RankMerit returns standard competition ranks ("1, 2, 2, 4") for keys:
// passed students first, then higher GPA, then higher total marks. Equal
// keys share a position. The result is aligned with the input order.
func RankMerit(keys []MeritKey) []int {
	order := make([]int, len(keys))
	for i := range order {
		order[i] = i
	}
	better := func(a, b MeritKey) bool {
		if a.Passed != b.Passed {
			return a.Passed
		}
		if a.GPA != b.GPA {
			return a.GPA > b.GPA
		}
		return a.Total > b.Total
	}
	sort.SliceStable(order, func(x, y int) bool { return better(keys[order[x]], keys[order[y]]) })
	ranks := make([]int, len(keys))
	for i, idx := range order {
		if i > 0 && keys[idx] == keys[order[i-1]] {
			ranks[idx] = ranks[order[i-1]]
		} else {
			ranks[idx] = i + 1
		}
	}
	return ranks
}

// Unlock reopens a published exam for corrections. The cached results are
// removed (they'll be recomputed on the next publish) and the unlock is
// audited with its reason.
func (s *service) Unlock(ctx context.Context, examID uuid.UUID, reason string) (Exam, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Exam{}, err
	}
	reason = strings.TrimSpace(reason)
	if len(reason) < 5 {
		return Exam{}, errInvalid(map[string]any{"reason": "explain why (at least 5 characters)"})
	}
	if _, err := s.GetExam(ctx, examID); err != nil {
		return Exam{}, err
	}
	err = s.repo.inTx(ctx, func(q *examsdb.Queries, tx pgx.Tx) error {
		locked, err := q.GetExamForUpdate(ctx, examsdb.GetExamForUpdateParams{ID: examID, SchoolID: sid})
		if err != nil {
			return wrap("lock exam", err)
		}
		if locked.Status != StatusPublished {
			return ErrNotPublished
		}
		if err := q.DeleteExamResults(ctx, examsdb.DeleteExamResultsParams{ExamID: examID, SchoolID: sid}); err != nil {
			return wrap("clear results", err)
		}
		if _, err := q.SetExamDraft(ctx, examsdb.SetExamDraftParams{ID: examID, SchoolID: sid}); err != nil {
			return wrap("unlock exam", err)
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "exam.unlock", Entity: "exam", EntityID: &examID,
			Before: map[string]any{"status": StatusPublished, "published_at": locked.PublishedAt},
			After:  map[string]any{"status": StatusDraft, "reason": reason},
		})
	})
	if err != nil {
		return Exam{}, err
	}
	return s.GetExam(ctx, examID)
}

// ---------------------------------------------------------------- reading

func (s *service) publishedExam(ctx context.Context, examID uuid.UUID) (Exam, error) {
	exam, err := s.GetExam(ctx, examID)
	if err != nil {
		return Exam{}, err
	}
	if exam.Status != StatusPublished {
		return Exam{}, ErrNotPublished
	}
	return exam, nil
}

// SectionResults is the merit list of one section (teachers: own sections).
func (s *service) SectionResults(ctx context.Context, examID, sectionID uuid.UUID) (SectionResults, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return SectionResults{}, err
	}
	exam, err := s.publishedExam(ctx, examID)
	if err != nil {
		return SectionResults{}, err
	}
	sec, err := s.academics.GetSection(ctx, sectionID)
	if err != nil {
		return SectionResults{}, err
	}
	if sec.ClassID != exam.ClassID {
		return SectionResults{}, errInvalid(map[string]any{"section_id": "section is not in the exam's class"})
	}
	all, allowed, err := s.scope.AllowedSections(ctx)
	if err != nil {
		return SectionResults{}, err
	}
	if !all && !contains(allowed, sectionID) {
		return SectionResults{}, ErrSectionNotAssigned
	}

	rows, err := s.repo.q.ListSectionResults(ctx, examsdb.ListSectionResultsParams{SchoolID: sid, ExamID: examID, SectionID: sectionID})
	if err != nil {
		return SectionResults{}, wrap("list results", err)
	}
	roster, err := s.students.ListRoster(ctx, sectionID, exam.AcademicYearID)
	if err != nil {
		return SectionResults{}, err
	}
	who := map[uuid.UUID]students.RosterEntry{}
	for _, r := range roster {
		who[r.EnrollmentID] = r
	}

	out := SectionResults{Exam: exam, SectionID: sec.ID, SectionName: sec.Name, Rows: make([]ResultRow, len(rows))}
	for i, r := range rows {
		st := who[r.EnrollmentID]
		out.Rows[i] = ResultRow{
			EnrollmentID: r.EnrollmentID, StudentCode: st.StudentCode, FullName: st.FullName, FullNameBn: st.FullNameBn,
			Roll: st.Roll, TotalMarks: int(r.TotalMarks), FullMarks: int(r.FullMarks), GPA: int(r.GpaX100),
			Letter: r.LetterGrade, Passed: r.IsPass, FailedSubjects: int(r.FailedSubjects), MeritPosition: ptrPos(r.MeritPosition),
		}
		if r.IsPass {
			out.Passed++
		} else {
			out.Failed++
		}
		if r.GpaX100 == 500 {
			out.GoldenAPlus++
		}
	}
	return out, nil
}

// StudentResult is one student's marksheet. The students module's
// GetEnrollment applies the section scope (404 for other sections).
func (s *service) StudentResult(ctx context.Context, examID, enrollmentID uuid.UUID) (Marksheet, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Marksheet{}, err
	}
	exam, err := s.publishedExam(ctx, examID)
	if err != nil {
		return Marksheet{}, err
	}
	enr, err := s.students.GetEnrollment(ctx, enrollmentID)
	if err != nil {
		return Marksheet{}, err
	}
	r, err := s.repo.q.GetResult(ctx, examsdb.GetResultParams{SchoolID: sid, ExamID: examID, EnrollmentID: enrollmentID})
	if isNotFound(err) {
		return Marksheet{}, ErrResultNotFound
	}
	if err != nil {
		return Marksheet{}, wrap("get result", err)
	}
	var subs []MarksheetSubject
	if err := json.Unmarshal(r.Subjects, &subs); err != nil {
		return Marksheet{}, wrap("decode result subjects", err)
	}
	roster, err := s.students.ListRoster(ctx, enr.SectionID, exam.AcademicYearID)
	if err != nil {
		return Marksheet{}, err
	}
	idx := slices.IndexFunc(roster, func(e students.RosterEntry) bool { return e.EnrollmentID == enrollmentID })
	var st students.RosterEntry
	if idx >= 0 {
		st = roster[idx]
	}
	sectionRows, err := s.repo.q.ListSectionResults(ctx, examsdb.ListSectionResultsParams{SchoolID: sid, ExamID: examID, SectionID: r.SectionID})
	if err != nil {
		return Marksheet{}, wrap("count section", err)
	}
	var school SchoolInfo
	if s.schools != nil {
		if school, err = s.schools.CurrentSchool(ctx); err != nil {
			return Marksheet{}, err
		}
	}
	return Marksheet{
		Exam: exam, School: school, EnrollmentID: enrollmentID, StudentCode: st.StudentCode, FullName: st.FullName,
		FullNameBn: st.FullNameBn, Roll: enr.Roll, ClassName: enr.ClassName, SectionName: enr.SectionName,
		Subjects: subs, TotalMarks: int(r.TotalMarks), FullMarks: int(r.FullMarks), GPA: int(r.GpaX100),
		Letter: r.LetterGrade, Passed: r.IsPass, FailedSubjects: int(r.FailedSubjects),
		MeritPosition: ptrPos(r.MeritPosition), SectionSize: len(sectionRows),
	}, nil
}

// EnrollmentResults lists published results of one enrollment (profile tab).
func (s *service) EnrollmentResults(ctx context.Context, enrollmentID uuid.UUID) ([]ResultSummary, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := s.students.GetEnrollment(ctx, enrollmentID); err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListEnrollmentResults(ctx, examsdb.ListEnrollmentResultsParams{SchoolID: sid, EnrollmentID: enrollmentID})
	if err != nil {
		return nil, wrap("list results", err)
	}
	out := make([]ResultSummary, len(rows))
	for i, r := range rows {
		out[i] = ResultSummary{
			ExamID: r.ExamID, ExamName: r.ExamName, PublishedAt: r.PublishedAt, TotalMarks: int(r.TotalMarks),
			FullMarks: int(r.FullMarks), GPA: int(r.GpaX100), Letter: r.LetterGrade, Passed: r.IsPass,
			MeritPosition: ptrPos(r.MeritPosition),
		}
	}
	return out, nil
}

func ptrPos(p *int32) *int {
	if p == nil {
		return nil
	}
	v := int(*p)
	return &v
}
