package exams

import (
	"context"
	"io"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams/examsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the exams module's public API.
type Service interface {
	ListExams(ctx context.Context, yearID, classID *uuid.UUID) ([]Exam, error)
	GetExam(ctx context.Context, id uuid.UUID) (Exam, error)
	CreateExam(ctx context.Context, in ExamInput) (Exam, error)
	UpdateExam(ctx context.Context, id uuid.UUID, in ExamInput) (Exam, error)
	DeleteExam(ctx context.Context, id uuid.UUID) error
	UpdateExamSubject(ctx context.Context, examID, examSubjectID uuid.UUID, in ExamSubjectInput) (ExamSubject, error)

	MarksGrid(ctx context.Context, examID, examSubjectID, sectionID uuid.UUID) (MarksGrid, error)
	SaveMarks(ctx context.Context, examID, examSubjectID, sectionID uuid.UUID, rows []MarkInput) (MarksGrid, error)
	// MarksProgress counts entered marks per subject and section (dashboards).
	MarksProgress(ctx context.Context, examID uuid.UUID, sectionIDs []uuid.UUID) ([]MarksProgress, error)

	Publish(ctx context.Context, examID uuid.UUID, allowMissing bool) (PublishSummary, error)
	Unlock(ctx context.Context, examID uuid.UUID, reason string) (Exam, error)

	SectionResults(ctx context.Context, examID, sectionID uuid.UUID) (SectionResults, error)
	StudentResult(ctx context.Context, examID, enrollmentID uuid.UUID) (Marksheet, error)
	EnrollmentResults(ctx context.Context, enrollmentID uuid.UUID) ([]ResultSummary, error)
	MarksheetPDF(ctx context.Context, examID, enrollmentID uuid.UUID) (filename string, pdf io.Reader, err error)
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	students  Students
	scope     Scope
	schools   Schools
	pdf       PDFRenderer
}

// Deps groups the service's collaborators.
type Deps struct {
	Pool      *pgxpool.Pool
	Academics Academics
	Students  Students
	Scope     Scope
	Schools   Schools     // school name/address for marksheets
	PDF       PDFRenderer // nil disables marksheet PDFs
}

// NewService builds the exams service.
func NewService(d Deps) Service {
	return &service{
		repo: &repository{pool: d.Pool, q: examsdb.New(d.Pool)}, academics: d.Academics, students: d.Students,
		scope: d.Scope, schools: d.Schools, pdf: d.PDF,
	}
}

// ------------------------------------------------------------------ exams

func (s *service) ListExams(ctx context.Context, yearID, classID *uuid.UUID) ([]Exam, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListExams(ctx, examsdb.ListExamsParams{SchoolID: sid, AcademicYearID: yid, ClassID: classID})
	if err != nil {
		return nil, wrap("list exams", err)
	}
	out := make([]Exam, len(rows))
	names := map[uuid.UUID]string{}
	for i, r := range rows {
		if _, ok := names[r.ClassID]; !ok {
			if c, err := s.academics.GetClass(ctx, r.ClassID); err == nil {
				names[r.ClassID] = c.Name
			}
		}
		out[i] = toExam(r, names[r.ClassID], nil)
	}
	return out, nil
}

func (s *service) GetExam(ctx context.Context, id uuid.UUID) (Exam, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Exam{}, err
	}
	r, err := s.repo.q.GetExam(ctx, examsdb.GetExamParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Exam{}, ErrExamNotFound
	}
	if err != nil {
		return Exam{}, wrap("get exam", err)
	}
	return s.describe(ctx, r)
}

// describe adds the class name and the subjects with their names.
func (s *service) describe(ctx context.Context, r examsdb.Exam) (Exam, error) {
	sid, _ := tenant.SchoolID(ctx)
	cl, err := s.academics.GetClass(ctx, r.ClassID)
	if err != nil {
		return Exam{}, err
	}
	subs, err := s.repo.q.ListExamSubjects(ctx, examsdb.ListExamSubjectsParams{ExamID: r.ID, SchoolID: sid})
	if err != nil {
		return Exam{}, wrap("list exam subjects", err)
	}
	names, err := s.subjectNames(ctx)
	if err != nil {
		return Exam{}, err
	}
	list := make([]ExamSubject, len(subs))
	for i, es := range subs {
		list[i] = toExamSubject(es, names[es.SubjectID])
	}
	return toExam(r, cl.Name, list), nil
}

// subjectNames loads every subject of the school (all pages).
func (s *service) subjectNames(ctx context.Context) (map[uuid.UUID]academics.Subject, error) {
	m := map[uuid.UUID]academics.Subject{}
	for page := 1; ; page++ {
		subs, total, err := s.academics.ListSubjects(ctx, "", httpx.Page{Page: page, PageSize: httpx.MaxPageSize})
		if err != nil {
			return nil, err
		}
		for _, sub := range subs {
			m[sub.ID] = sub
		}
		if int64(page*httpx.MaxPageSize) >= total {
			return m, nil
		}
	}
}

func (s *service) yearID(ctx context.Context, id *uuid.UUID) (uuid.UUID, error) {
	if id != nil {
		y, err := s.academics.GetAcademicYear(ctx, *id)
		if err != nil {
			if httpx.AsAppError(err).Status == 404 {
				return uuid.Nil, errInvalid(map[string]any{"academic_year_id": "academic year not found"})
			}
			return uuid.Nil, err
		}
		return y.ID, nil
	}
	y, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	return y.ID, nil
}

func validateExam(in ExamInput) error {
	d := map[string]any{}
	if strings.TrimSpace(in.Name) == "" {
		d["name"] = "is required"
	}
	if in.StartDate != nil && in.EndDate != nil && in.EndDate.Before(*in.StartDate) {
		d["end_date"] = "must not be before start_date"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// CreateExam creates the exam and copies the class's subjects (with their
// marks schemes and optional flag) into exam_subjects, in one transaction.
func (s *service) CreateExam(ctx context.Context, in ExamInput) (Exam, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Exam{}, err
	}
	if err := validateExam(in); err != nil {
		return Exam{}, err
	}
	yid, err := s.yearID(ctx, in.AcademicYearID)
	if err != nil {
		return Exam{}, err
	}
	if _, err := s.academics.GetClass(ctx, in.ClassID); err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return Exam{}, errInvalid(map[string]any{"class_id": "class not found"})
		}
		return Exam{}, err
	}
	classSubjects, err := s.academics.ListClassSubjects(ctx, in.ClassID)
	if err != nil {
		return Exam{}, err
	}
	if len(classSubjects) == 0 {
		return Exam{}, errInvalid(map[string]any{"class_id": "this class has no subjects yet; assign subjects first"})
	}

	id, err := uuid.NewV7()
	if err != nil {
		return Exam{}, err
	}
	var created examsdb.Exam
	err = s.repo.inTx(ctx, func(q *examsdb.Queries, _ pgx.Tx) error {
		created, err = q.CreateExam(ctx, examsdb.CreateExamParams{
			ID: id, SchoolID: sid, AcademicYearID: yid, ClassID: in.ClassID,
			Name: strings.TrimSpace(in.Name), StartDate: in.StartDate, EndDate: in.EndDate,
		})
		if pgConstraint(err) == "uq_exams_name" {
			return httpx.NewError(409, "duplicate", "this class already has an exam with this name").
				WithDetails(map[string]any{"name": "is already used"})
		}
		if err != nil {
			return wrap("create exam", err)
		}
		for i, cs := range classSubjects {
			esID, err := uuid.NewV7()
			if err != nil {
				return err
			}
			sub := cs.Subject
			if _, err := q.CreateExamSubject(ctx, examsdb.CreateExamSubjectParams{
				ID: esID, SchoolID: sid, ExamID: created.ID, SubjectID: sub.ID, IsOptional: cs.IsOptional,
				DisplayOrder: int16(i),
				CqFullMarks:  int16(sub.CQ.FullMarks), CqPassMarks: int16(sub.CQ.PassMarks),
				McqFullMarks: int16(sub.MCQ.FullMarks), McqPassMarks: int16(sub.MCQ.PassMarks),
				PracticalFullMarks: int16(sub.Practical.FullMarks), PracticalPassMarks: int16(sub.Practical.PassMarks),
			}); err != nil {
				return wrap("create exam subject", err)
			}
		}
		return nil
	})
	if err != nil {
		return Exam{}, err
	}
	return s.describe(ctx, created)
}

func (s *service) UpdateExam(ctx context.Context, id uuid.UUID, in ExamInput) (Exam, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Exam{}, err
	}
	if err := validateExam(in); err != nil {
		return Exam{}, err
	}
	cur, err := s.GetExam(ctx, id)
	if err != nil {
		return Exam{}, err
	}
	if cur.Status != StatusDraft {
		return Exam{}, ErrExamLocked
	}
	r, err := s.repo.q.UpdateExam(ctx, examsdb.UpdateExamParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), StartDate: in.StartDate, EndDate: in.EndDate,
	})
	if pgConstraint(err) == "uq_exams_name" {
		return Exam{}, httpx.NewError(409, "duplicate", "this class already has an exam with this name").
			WithDetails(map[string]any{"name": "is already used"})
	}
	if err != nil {
		return Exam{}, wrap("update exam", err)
	}
	return s.describe(ctx, r)
}

// DeleteExam removes a draft exam that has no marks yet.
func (s *service) DeleteExam(ctx context.Context, id uuid.UUID) error {
	cur, err := s.GetExam(ctx, id)
	if err != nil {
		return err
	}
	if cur.Status != StatusDraft {
		return ErrExamLocked
	}
	sid, _ := tenant.SchoolID(ctx)
	n, err := s.repo.q.CountExamMarks(ctx, examsdb.CountExamMarksParams{ExamID: id, SchoolID: sid})
	if err != nil {
		return wrap("count marks", err)
	}
	if n > 0 {
		return ErrExamHasMarks
	}
	return wrap("delete exam", s.repo.q.SoftDeleteExam(ctx, examsdb.SoftDeleteExamParams{ID: id, SchoolID: sid}))
}

// UpdateExamSubject changes the date (any time while draft) and the marks
// scheme (only while no marks exist for the subject).
func (s *service) UpdateExamSubject(ctx context.Context, examID, examSubjectID uuid.UUID, in ExamSubjectInput) (ExamSubject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return ExamSubject{}, err
	}
	exam, err := s.GetExam(ctx, examID)
	if err != nil {
		return ExamSubject{}, err
	}
	if exam.Status != StatusDraft {
		return ExamSubject{}, ErrExamLocked
	}
	cur, err := s.repo.q.GetExamSubject(ctx, examsdb.GetExamSubjectParams{ID: examSubjectID, ExamID: examID, SchoolID: sid})
	if isNotFound(err) {
		return ExamSubject{}, ErrExamSubjectNotFound
	}
	if err != nil {
		return ExamSubject{}, wrap("get exam subject", err)
	}
	if err := validateScheme(in); err != nil {
		return ExamSubject{}, err
	}
	schemeChanged := int(cur.CqFullMarks) != in.CQ.Full || int(cur.CqPassMarks) != in.CQ.Pass ||
		int(cur.McqFullMarks) != in.MCQ.Full || int(cur.McqPassMarks) != in.MCQ.Pass ||
		int(cur.PracticalFullMarks) != in.Practical.Full || int(cur.PracticalPassMarks) != in.Practical.Pass
	if schemeChanged {
		n, err := s.repo.q.CountExamSubjectMarks(ctx, examsdb.CountExamSubjectMarksParams{ExamSubjectID: examSubjectID, SchoolID: sid})
		if err != nil {
			return ExamSubject{}, wrap("count marks", err)
		}
		if n > 0 {
			return ExamSubject{}, ErrExamHasMarks
		}
	}
	r, err := s.repo.q.UpdateExamSubject(ctx, examsdb.UpdateExamSubjectParams{
		ID: examSubjectID, ExamID: examID, SchoolID: sid, ExamDate: in.ExamDate,
		CqFullMarks: int16(in.CQ.Full), CqPassMarks: int16(in.CQ.Pass),
		McqFullMarks: int16(in.MCQ.Full), McqPassMarks: int16(in.MCQ.Pass),
		PracticalFullMarks: int16(in.Practical.Full), PracticalPassMarks: int16(in.Practical.Pass),
	})
	if err != nil {
		return ExamSubject{}, wrap("update exam subject", err)
	}
	names, err := s.subjectNames(ctx)
	if err != nil {
		return ExamSubject{}, err
	}
	return toExamSubject(r, names[r.SubjectID]), nil
}

func validateScheme(in ExamSubjectInput) error {
	d := map[string]any{}
	for name, p := range map[string]Scheme{"cq": in.CQ, "mcq": in.MCQ, "practical": in.Practical} {
		if p.Full < 0 || p.Full > 1000 {
			d[name+"_full_marks"] = "must be between 0 and 1000"
		}
		if p.Pass < 0 || p.Pass > p.Full {
			d[name+"_pass_marks"] = "must be between 0 and full marks"
		}
	}
	if in.CQ.Full+in.MCQ.Full+in.Practical.Full <= 0 {
		d["cq_full_marks"] = "at least one part must have full marks"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// ---------------------------------------------------------------- mapping

func toExam(r examsdb.Exam, className string, subjects []ExamSubject) Exam {
	if subjects == nil {
		subjects = []ExamSubject{}
	}
	return Exam{
		ID: r.ID, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID, ClassName: className, Name: r.Name,
		StartDate: r.StartDate, EndDate: r.EndDate, Status: r.Status, PublishedAt: r.PublishedAt,
		Subjects: subjects, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toExamSubject(r examsdb.ExamSubject, sub academics.Subject) ExamSubject {
	return ExamSubject{
		ID: r.ID, SubjectID: r.SubjectID, Code: sub.Code, Name: sub.Name, NameBn: sub.NameBn,
		ExamDate: r.ExamDate, IsOptional: r.IsOptional, DisplayOrder: int(r.DisplayOrder),
		CQ:        Scheme{int(r.CqFullMarks), int(r.CqPassMarks)},
		MCQ:       Scheme{int(r.McqFullMarks), int(r.McqPassMarks)},
		Practical: Scheme{int(r.PracticalFullMarks), int(r.PracticalPassMarks)},
	}
}
