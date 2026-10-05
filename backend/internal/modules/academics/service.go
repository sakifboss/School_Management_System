package academics

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics/academicsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the academics module's public API. Every method works inside
// the caller's school, taken from ctx (never from input).
type Service interface {
	ListAcademicYears(ctx context.Context, p httpx.Page) ([]AcademicYear, int64, error)
	GetAcademicYear(ctx context.Context, id uuid.UUID) (AcademicYear, error)
	GetActiveAcademicYear(ctx context.Context) (AcademicYear, error)
	CreateAcademicYear(ctx context.Context, in AcademicYearInput) (AcademicYear, error)
	UpdateAcademicYear(ctx context.Context, id uuid.UUID, in AcademicYearInput) (AcademicYear, error)
	ActivateAcademicYear(ctx context.Context, id uuid.UUID) (AcademicYear, error)
	DeleteAcademicYear(ctx context.Context, id uuid.UUID) error

	ListClasses(ctx context.Context, p httpx.Page) ([]Class, int64, error)
	GetClass(ctx context.Context, id uuid.UUID) (Class, error)
	CreateClass(ctx context.Context, in ClassInput) (Class, error)
	UpdateClass(ctx context.Context, id uuid.UUID, in ClassInput) (Class, error)
	DeleteClass(ctx context.Context, id uuid.UUID) error

	ListSections(ctx context.Context, classID uuid.UUID) ([]Section, error)
	GetSection(ctx context.Context, id uuid.UUID) (Section, error)
	CreateSection(ctx context.Context, classID uuid.UUID, in SectionInput) (Section, error)
	UpdateSection(ctx context.Context, id uuid.UUID, in SectionInput) (Section, error)
	DeleteSection(ctx context.Context, id uuid.UUID) error

	ListSubjects(ctx context.Context, search string, p httpx.Page) ([]Subject, int64, error)
	GetSubject(ctx context.Context, id uuid.UUID) (Subject, error)
	CreateSubject(ctx context.Context, in SubjectInput) (Subject, error)
	UpdateSubject(ctx context.Context, id uuid.UUID, in SubjectInput) (Subject, error)
	DeleteSubject(ctx context.Context, id uuid.UUID) error

	ListClassSubjects(ctx context.Context, classID uuid.UUID) ([]ClassSubject, error)
	SetClassSubjects(ctx context.Context, classID uuid.UUID, in []ClassSubjectInput) ([]ClassSubject, error)
}

var _ Service = (*service)(nil)

type service struct {
	repo  *repository
	usage UsageChecker
}

// NewService builds the academics service. Options are variadic so existing
// callers (tests, seed) keep working without passing anything.
func NewService(pool *pgxpool.Pool, opts ...Option) Service {
	s := &service{repo: newRepository(pool), usage: UsageFuncs{}}
	for _, o := range opts {
		o(s)
	}
	return s
}

// ------------------------------------------------------- academic years

func (s *service) ListAcademicYears(ctx context.Context, p httpx.Page) ([]AcademicYear, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := s.repo.q.ListAcademicYears(ctx, academicsdb.ListAcademicYearsParams{SchoolID: sid, Limit: p.Limit(), Offset: p.Offset()})
	if err != nil {
		return nil, 0, wrap("list academic years", err)
	}
	total, err := s.repo.q.CountAcademicYears(ctx, sid)
	if err != nil {
		return nil, 0, wrap("count academic years", err)
	}
	out := make([]AcademicYear, len(rows))
	for i, r := range rows {
		out[i] = toYear(r)
	}
	return out, total, nil
}

func (s *service) GetAcademicYear(ctx context.Context, id uuid.UUID) (AcademicYear, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return AcademicYear{}, err
	}
	y, err := s.repo.q.GetAcademicYear(ctx, academicsdb.GetAcademicYearParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return AcademicYear{}, ErrYearNotFound
	}
	if err != nil {
		return AcademicYear{}, wrap("get academic year", err)
	}
	return toYear(y), nil
}

// GetActiveAcademicYear is used by later modules (enrollments, attendance...).
func (s *service) GetActiveAcademicYear(ctx context.Context) (AcademicYear, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return AcademicYear{}, err
	}
	y, err := s.repo.q.GetActiveAcademicYear(ctx, sid)
	if isNotFound(err) {
		return AcademicYear{}, ErrNoActiveYear
	}
	if err != nil {
		return AcademicYear{}, wrap("get active academic year", err)
	}
	return toYear(y), nil
}

func validateYear(in AcademicYearInput) error {
	if !in.EndDate.After(in.StartDate) {
		return errInvalid(map[string]any{"end_date": "must be after start_date"})
	}
	return nil
}

func (s *service) CreateAcademicYear(ctx context.Context, in AcademicYearInput) (AcademicYear, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return AcademicYear{}, err
	}
	if err := validateYear(in); err != nil {
		return AcademicYear{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return AcademicYear{}, err
	}
	y, err := s.repo.q.CreateAcademicYear(ctx, academicsdb.CreateAcademicYearParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), StartDate: in.StartDate, EndDate: in.EndDate,
	})
	if err != nil {
		return AcademicYear{}, mapWriteErr("create academic year", err)
	}
	return toYear(y), nil
}

func (s *service) UpdateAcademicYear(ctx context.Context, id uuid.UUID, in AcademicYearInput) (AcademicYear, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return AcademicYear{}, err
	}
	if err := validateYear(in); err != nil {
		return AcademicYear{}, err
	}
	y, err := s.repo.q.UpdateAcademicYear(ctx, academicsdb.UpdateAcademicYearParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), StartDate: in.StartDate, EndDate: in.EndDate,
	})
	if isNotFound(err) {
		return AcademicYear{}, ErrYearNotFound
	}
	if err != nil {
		return AcademicYear{}, mapWriteErr("update academic year", err)
	}
	return toYear(y), nil
}

// ActivateAcademicYear makes id the only active year of the school. Both
// steps run in one transaction so there is never a moment with two active
// years (the partial unique index would reject that anyway).
func (s *service) ActivateAcademicYear(ctx context.Context, id uuid.UUID) (AcademicYear, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return AcademicYear{}, err
	}
	var y academicsdb.AcademicYear
	err = s.repo.inTx(ctx, func(q *academicsdb.Queries) error {
		if _, err := q.GetAcademicYear(ctx, academicsdb.GetAcademicYearParams{ID: id, SchoolID: sid}); err != nil {
			return err
		}
		if err := q.DeactivateAcademicYears(ctx, sid); err != nil {
			return err
		}
		y, err = q.ActivateAcademicYear(ctx, academicsdb.ActivateAcademicYearParams{ID: id, SchoolID: sid})
		return err
	})
	if isNotFound(err) {
		return AcademicYear{}, ErrYearNotFound
	}
	if err != nil {
		return AcademicYear{}, wrap("activate academic year", err)
	}
	return toYear(y), nil
}

func (s *service) DeleteAcademicYear(ctx context.Context, id uuid.UUID) error {
	y, err := s.GetAcademicYear(ctx, id)
	if err != nil {
		return err
	}
	if y.IsActive {
		return ErrActiveYearDelete
	}
	inUse, err := s.usage.AcademicYearInUse(ctx, id)
	if err != nil {
		return wrap("check year usage", err)
	}
	if inUse {
		return ErrYearInUse
	}
	sid, _ := tenant.SchoolID(ctx) // already checked by GetAcademicYear
	if err := s.repo.q.SoftDeleteAcademicYear(ctx, academicsdb.SoftDeleteAcademicYearParams{ID: id, SchoolID: sid}); err != nil {
		return wrap("delete academic year", err)
	}
	return nil
}

// -------------------------------------------------------------- classes

func (s *service) ListClasses(ctx context.Context, p httpx.Page) ([]Class, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	rows, err := s.repo.q.ListClasses(ctx, academicsdb.ListClassesParams{SchoolID: sid, Limit: p.Limit(), Offset: p.Offset()})
	if err != nil {
		return nil, 0, wrap("list classes", err)
	}
	total, err := s.repo.q.CountClasses(ctx, sid)
	if err != nil {
		return nil, 0, wrap("count classes", err)
	}

	// Load all sections for this page in ONE query instead of one query per
	// class (avoids the "N+1 queries" problem).
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	secRows, err := s.repo.q.ListSectionsByClasses(ctx, academicsdb.ListSectionsByClassesParams{ClassIds: ids, SchoolID: sid})
	if err != nil {
		return nil, 0, wrap("list sections", err)
	}
	byClass := make(map[uuid.UUID][]Section, len(rows))
	for _, sr := range secRows {
		byClass[sr.ClassID] = append(byClass[sr.ClassID], toSection(sr))
	}

	out := make([]Class, len(rows))
	for i, r := range rows {
		out[i] = toClass(r, byClass[r.ID])
	}
	return out, total, nil
}

func (s *service) GetClass(ctx context.Context, id uuid.UUID) (Class, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Class{}, err
	}
	c, err := s.repo.q.GetClass(ctx, academicsdb.GetClassParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Class{}, ErrClassNotFound
	}
	if err != nil {
		return Class{}, wrap("get class", err)
	}
	secs, err := s.ListSections(ctx, id)
	if err != nil {
		return Class{}, err
	}
	return toClass(c, secs), nil
}

func (s *service) CreateClass(ctx context.Context, in ClassInput) (Class, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Class{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Class{}, err
	}
	c, err := s.repo.q.CreateClass(ctx, academicsdb.CreateClassParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), NumericLevel: int16(in.NumericLevel),
	})
	if err != nil {
		return Class{}, mapWriteErr("create class", err)
	}
	return toClass(c, nil), nil
}

func (s *service) UpdateClass(ctx context.Context, id uuid.UUID, in ClassInput) (Class, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Class{}, err
	}
	_, err = s.repo.q.UpdateClass(ctx, academicsdb.UpdateClassParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), NumericLevel: int16(in.NumericLevel),
	})
	if isNotFound(err) {
		return Class{}, ErrClassNotFound
	}
	if err != nil {
		return Class{}, mapWriteErr("update class", err)
	}
	return s.GetClass(ctx, id)
}

func (s *service) DeleteClass(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	if _, err := s.repo.q.GetClass(ctx, academicsdb.GetClassParams{ID: id, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return ErrClassNotFound
		}
		return wrap("get class", err)
	}
	n, err := s.repo.q.CountSectionsByClass(ctx, academicsdb.CountSectionsByClassParams{ClassID: id, SchoolID: sid})
	if err != nil {
		return wrap("count sections", err)
	}
	if n > 0 {
		return ErrClassHasSections
	}
	if err := s.repo.q.SoftDeleteClass(ctx, academicsdb.SoftDeleteClassParams{ID: id, SchoolID: sid}); err != nil {
		return wrap("delete class", err)
	}
	return nil
}

// ------------------------------------------------------------- sections

func (s *service) ListSections(ctx context.Context, classID uuid.UUID) ([]Section, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListSectionsByClass(ctx, academicsdb.ListSectionsByClassParams{ClassID: classID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list sections", err)
	}
	out := make([]Section, len(rows))
	for i, r := range rows {
		out[i] = toSection(r)
	}
	return out, nil
}

func (s *service) GetSection(ctx context.Context, id uuid.UUID) (Section, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Section{}, err
	}
	r, err := s.repo.q.GetSection(ctx, academicsdb.GetSectionParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Section{}, ErrSectionNotFound
	}
	if err != nil {
		return Section{}, wrap("get section", err)
	}
	return toSection(r), nil
}

func (s *service) CreateSection(ctx context.Context, classID uuid.UUID, in SectionInput) (Section, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Section{}, err
	}
	// The class must exist in THIS school; otherwise a caller could attach a
	// section to another school's class by guessing its ID.
	if _, err := s.repo.q.GetClass(ctx, academicsdb.GetClassParams{ID: classID, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return Section{}, ErrClassNotFound
		}
		return Section{}, wrap("get class", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Section{}, err
	}
	r, err := s.repo.q.CreateSection(ctx, academicsdb.CreateSectionParams{
		ID: id, SchoolID: sid, ClassID: classID, Name: strings.TrimSpace(in.Name), Capacity: toInt32Ptr(in.Capacity),
	})
	if err != nil {
		return Section{}, mapWriteErr("create section", err)
	}
	return toSection(r), nil
}

func (s *service) UpdateSection(ctx context.Context, id uuid.UUID, in SectionInput) (Section, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Section{}, err
	}
	r, err := s.repo.q.UpdateSection(ctx, academicsdb.UpdateSectionParams{
		ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), Capacity: toInt32Ptr(in.Capacity),
	})
	if isNotFound(err) {
		return Section{}, ErrSectionNotFound
	}
	if err != nil {
		return Section{}, mapWriteErr("update section", err)
	}
	return toSection(r), nil
}

func (s *service) DeleteSection(ctx context.Context, id uuid.UUID) error {
	if _, err := s.GetSection(ctx, id); err != nil {
		return err
	}
	inUse, err := s.usage.SectionInUse(ctx, id)
	if err != nil {
		return wrap("check section usage", err)
	}
	if inUse {
		return ErrSectionInUse
	}
	sid, _ := tenant.SchoolID(ctx)
	if err := s.repo.q.SoftDeleteSection(ctx, academicsdb.SoftDeleteSectionParams{ID: id, SchoolID: sid}); err != nil {
		return wrap("delete section", err)
	}
	return nil
}

// ------------------------------------------------------------- subjects

func (s *service) ListSubjects(ctx context.Context, search string, p httpx.Page) ([]Subject, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	search = strings.TrimSpace(search)
	rows, err := s.repo.q.ListSubjects(ctx, academicsdb.ListSubjectsParams{SchoolID: sid, Search: search, Lim: p.Limit(), Off: p.Offset()})
	if err != nil {
		return nil, 0, wrap("list subjects", err)
	}
	total, err := s.repo.q.CountSubjects(ctx, academicsdb.CountSubjectsParams{SchoolID: sid, Search: search})
	if err != nil {
		return nil, 0, wrap("count subjects", err)
	}
	out := make([]Subject, len(rows))
	for i, r := range rows {
		out[i] = toSubject(r)
	}
	return out, total, nil
}

func (s *service) GetSubject(ctx context.Context, id uuid.UUID) (Subject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Subject{}, err
	}
	r, err := s.repo.q.GetSubject(ctx, academicsdb.GetSubjectParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Subject{}, ErrSubjectNotFound
	}
	if err != nil {
		return Subject{}, wrap("get subject", err)
	}
	return toSubject(r), nil
}

// validateSubject gives clear field errors before the DB check constraints
// would reject the row with a less friendly message.
func validateSubject(in SubjectInput) error {
	d := map[string]any{}
	check := func(prefix string, p MarkPart) {
		if p.FullMarks < 0 {
			d[prefix+"_full_marks"] = "must be 0 or more"
		}
		if p.PassMarks < 0 || p.PassMarks > p.FullMarks {
			d[prefix+"_pass_marks"] = "must be between 0 and full marks"
		}
	}
	check("cq", in.CQ)
	check("mcq", in.MCQ)
	check("practical", in.Practical)
	if in.CQ.FullMarks+in.MCQ.FullMarks+in.Practical.FullMarks <= 0 {
		d["cq_full_marks"] = "at least one part must have full marks"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

func (s *service) CreateSubject(ctx context.Context, in SubjectInput) (Subject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Subject{}, err
	}
	if err := validateSubject(in); err != nil {
		return Subject{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Subject{}, err
	}
	r, err := s.repo.q.CreateSubject(ctx, academicsdb.CreateSubjectParams{
		ID: id, SchoolID: sid, Code: strings.TrimSpace(in.Code), Name: strings.TrimSpace(in.Name), NameBn: strings.TrimSpace(in.NameBn),
		CqFullMarks: int16(in.CQ.FullMarks), CqPassMarks: int16(in.CQ.PassMarks),
		McqFullMarks: int16(in.MCQ.FullMarks), McqPassMarks: int16(in.MCQ.PassMarks),
		PracticalFullMarks: int16(in.Practical.FullMarks), PracticalPassMarks: int16(in.Practical.PassMarks),
	})
	if err != nil {
		return Subject{}, mapWriteErr("create subject", err)
	}
	return toSubject(r), nil
}

func (s *service) UpdateSubject(ctx context.Context, id uuid.UUID, in SubjectInput) (Subject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Subject{}, err
	}
	if err := validateSubject(in); err != nil {
		return Subject{}, err
	}
	r, err := s.repo.q.UpdateSubject(ctx, academicsdb.UpdateSubjectParams{
		ID: id, SchoolID: sid, Code: strings.TrimSpace(in.Code), Name: strings.TrimSpace(in.Name), NameBn: strings.TrimSpace(in.NameBn),
		CqFullMarks: int16(in.CQ.FullMarks), CqPassMarks: int16(in.CQ.PassMarks),
		McqFullMarks: int16(in.MCQ.FullMarks), McqPassMarks: int16(in.MCQ.PassMarks),
		PracticalFullMarks: int16(in.Practical.FullMarks), PracticalPassMarks: int16(in.Practical.PassMarks),
	})
	if isNotFound(err) {
		return Subject{}, ErrSubjectNotFound
	}
	if err != nil {
		return Subject{}, mapWriteErr("update subject", err)
	}
	return toSubject(r), nil
}

func (s *service) DeleteSubject(ctx context.Context, id uuid.UUID) error {
	if _, err := s.GetSubject(ctx, id); err != nil {
		return err
	}
	sid, _ := tenant.SchoolID(ctx)
	n, err := s.repo.q.CountClassesUsingSubject(ctx, academicsdb.CountClassesUsingSubjectParams{SubjectID: id, SchoolID: sid})
	if err != nil {
		return wrap("count subject usage", err)
	}
	if n > 0 {
		return ErrSubjectInUse
	}
	if err := s.repo.q.SoftDeleteSubject(ctx, academicsdb.SoftDeleteSubjectParams{ID: id, SchoolID: sid}); err != nil {
		return wrap("delete subject", err)
	}
	return nil
}

// ------------------------------------------------------- class subjects

func (s *service) ListClassSubjects(ctx context.Context, classID uuid.UUID) ([]ClassSubject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := s.repo.q.GetClass(ctx, academicsdb.GetClassParams{ID: classID, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return nil, ErrClassNotFound
		}
		return nil, wrap("get class", err)
	}
	return s.listClassSubjects(ctx, s.repo.q, classID, sid)
}

func (s *service) listClassSubjects(ctx context.Context, q *academicsdb.Queries, classID, sid uuid.UUID) ([]ClassSubject, error) {
	rows, err := q.ListClassSubjects(ctx, academicsdb.ListClassSubjectsParams{ClassID: classID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list class subjects", err)
	}
	out := make([]ClassSubject, len(rows))
	for i, r := range rows {
		out[i] = ClassSubject{
			Subject: Subject{
				ID: r.SubjectID, Code: r.Code, Name: r.Name, NameBn: r.NameBn,
				CQ:        MarkPart{int(r.CqFullMarks), int(r.CqPassMarks)},
				MCQ:       MarkPart{int(r.McqFullMarks), int(r.McqPassMarks)},
				Practical: MarkPart{int(r.PracticalFullMarks), int(r.PracticalPassMarks)},
			},
			IsOptional:   r.IsOptional,
			DisplayOrder: int(r.DisplayOrder),
		}
	}
	return out, nil
}

// SetClassSubjects replaces the class's whole subject list in one
// transaction. The order of `in` becomes the display order.
func (s *service) SetClassSubjects(ctx context.Context, classID uuid.UUID, in []ClassSubjectInput) ([]ClassSubject, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}

	ids := make([]uuid.UUID, 0, len(in))
	seen := make(map[uuid.UUID]bool, len(in))
	for _, cs := range in {
		if seen[cs.SubjectID] {
			return nil, errInvalid(map[string]any{"subjects": "contains a subject more than once"})
		}
		seen[cs.SubjectID] = true
		ids = append(ids, cs.SubjectID)
	}

	var out []ClassSubject
	err = s.repo.inTx(ctx, func(q *academicsdb.Queries) error {
		if _, err := q.GetClass(ctx, academicsdb.GetClassParams{ID: classID, SchoolID: sid}); err != nil {
			if isNotFound(err) {
				return ErrClassNotFound
			}
			return wrap("get class", err)
		}
		// Every subject must belong to this school.
		n, err := q.CountSubjectsInSchool(ctx, academicsdb.CountSubjectsInSchoolParams{Ids: ids, SchoolID: sid})
		if err != nil {
			return wrap("check subjects", err)
		}
		if int(n) != len(ids) {
			return errInvalid(map[string]any{"subjects": "contains an unknown subject"})
		}

		if err := q.DeleteClassSubjects(ctx, academicsdb.DeleteClassSubjectsParams{ClassID: classID, SchoolID: sid}); err != nil {
			return wrap("clear class subjects", err)
		}
		for i, cs := range in {
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			if err := q.InsertClassSubject(ctx, academicsdb.InsertClassSubjectParams{
				ID: id, SchoolID: sid, ClassID: classID, SubjectID: cs.SubjectID, IsOptional: cs.IsOptional, DisplayOrder: int16(i),
			}); err != nil {
				return wrap("insert class subject", err)
			}
		}
		out, err = s.listClassSubjects(ctx, q, classID, sid)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// --------------------------------------------------------------- errors

// mapWriteErr turns constraint violations into friendly API errors.
func mapWriteErr(op string, err error) error {
	switch pgConstraint(err) {
	case "uq_academic_years_name":
		return errDuplicate("name", "an academic year with this name already exists")
	case "chk_academic_years_dates":
		return errInvalid(map[string]any{"end_date": "must be after start_date"})
	case "uq_classes_name":
		return errDuplicate("name", "a class with this name already exists")
	case "uq_classes_level":
		return errDuplicate("numeric_level", "another class already has this level")
	case "uq_sections_name":
		return errDuplicate("name", "this class already has a section with this name")
	case "uq_subjects_code":
		return errDuplicate("code", "a subject with this code already exists")
	case "chk_subjects_cq", "chk_subjects_mcq", "chk_subjects_practical", "chk_subjects_has_marks":
		return errInvalid(map[string]any{"marks": "full and pass marks are inconsistent"})
	}
	return wrap(op, err)
}

// -------------------------------------------------------------- mapping

func toYear(r academicsdb.AcademicYear) AcademicYear {
	return AcademicYear{ID: r.ID, Name: r.Name, StartDate: r.StartDate, EndDate: r.EndDate, IsActive: r.IsActive, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

func toClass(r academicsdb.Class, secs []Section) Class {
	if secs == nil {
		secs = []Section{}
	}
	return Class{ID: r.ID, Name: r.Name, NumericLevel: int(r.NumericLevel), Sections: secs, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

func toSection(r academicsdb.Section) Section {
	var capacity *int
	if r.Capacity != nil {
		c := int(*r.Capacity)
		capacity = &c
	}
	return Section{ID: r.ID, ClassID: r.ClassID, Name: r.Name, Capacity: capacity, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

func toSubject(r academicsdb.Subject) Subject {
	return Subject{
		ID: r.ID, Code: r.Code, Name: r.Name, NameBn: r.NameBn,
		CQ:        MarkPart{int(r.CqFullMarks), int(r.CqPassMarks)},
		MCQ:       MarkPart{int(r.McqFullMarks), int(r.McqPassMarks)},
		Practical: MarkPart{int(r.PracticalFullMarks), int(r.PracticalPassMarks)},
		CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

func toInt32Ptr(p *int) *int32 {
	if p == nil {
		return nil
	}
	v := int32(*p)
	return &v
}
