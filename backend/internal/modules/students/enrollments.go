package students

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

func (s *service) GetEnrollment(ctx context.Context, id uuid.UUID) (Enrollment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Enrollment{}, err
	}
	e, err := s.repo.q.GetEnrollment(ctx, studentsdb.GetEnrollmentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Enrollment{}, ErrEnrollmentNotFound
	}
	if err != nil {
		return Enrollment{}, wrap("get enrollment", err)
	}
	all, allowed, err := s.scopeSet(ctx)
	if err != nil {
		return Enrollment{}, err
	}
	if !all && !allowed[e.SectionID] {
		return Enrollment{}, ErrEnrollmentNotFound
	}
	out := toEnrollment(e)
	if cat, err := s.loadCatalog(ctx); err == nil {
		cat.name(&out)
	}
	return out, nil
}

// UpdatePlacement moves an active enrollment to another section of the SAME
// class (and/or changes its roll) within the same academic year.
func (s *service) UpdatePlacement(ctx context.Context, enrollmentID, sectionID uuid.UUID, roll int) (Enrollment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Enrollment{}, err
	}
	if roll < 1 {
		return Enrollment{}, errInvalid(map[string]any{"roll": "must be 1 or more"})
	}
	cur, err := s.repo.q.GetEnrollment(ctx, studentsdb.GetEnrollmentParams{ID: enrollmentID, SchoolID: sid})
	if isNotFound(err) {
		return Enrollment{}, ErrEnrollmentNotFound
	}
	if err != nil {
		return Enrollment{}, wrap("get enrollment", err)
	}
	if cur.Status != EnrollmentActive {
		return Enrollment{}, ErrNotActive
	}
	yid := cur.AcademicYearID
	if _, err := s.resolvePlacement(ctx, Placement{AcademicYearID: &yid, ClassID: cur.ClassID, SectionID: sectionID, Roll: roll}, ""); err != nil {
		return Enrollment{}, err
	}

	e, err := s.repo.q.UpdateEnrollmentPlacement(ctx, studentsdb.UpdateEnrollmentPlacementParams{
		ID: enrollmentID, SchoolID: sid, SectionID: sectionID, Roll: int32(roll),
	})
	if pgConstraint(err) == "uq_enrollments_roll" {
		return Enrollment{}, errRollTaken("roll", roll)
	}
	if err != nil {
		return Enrollment{}, wrap("update enrollment", err)
	}
	return s.GetEnrollment(ctx, e.ID)
}

// Promote creates next-year enrollments for the given (active) enrollments
// of ONE class and marks the old ones "promoted". All or nothing.
func (s *service) Promote(ctx context.Context, in PromotionInput) ([]Enrollment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	if len(in.Items) == 0 {
		return nil, errInvalid(map[string]any{"items": "select at least one enrollment"})
	}
	if in.RollMode != RollKeep && in.RollMode != RollSequential && in.RollMode != RollManual {
		return nil, errInvalid(map[string]any{"roll_mode": "must be one of: keep sequential manual"})
	}

	// 1. Load and check the source enrollments.
	ids := make([]uuid.UUID, len(in.Items))
	seen := map[uuid.UUID]bool{}
	for i, it := range in.Items {
		if seen[it.EnrollmentID] {
			return nil, errInvalid(map[string]any{fmt.Sprintf("items[%d].enrollment_id", i): "is listed twice"})
		}
		seen[it.EnrollmentID] = true
		ids[i] = it.EnrollmentID
		if in.RollMode == RollManual && (it.Roll == nil || *it.Roll < 1) {
			return nil, errInvalid(map[string]any{fmt.Sprintf("items[%d].roll", i): "is required (1 or more) when roll_mode is manual"})
		}
	}
	rows, err := s.repo.q.GetEnrollmentsByIDs(ctx, studentsdb.GetEnrollmentsByIDsParams{Ids: ids, SchoolID: sid})
	if err != nil {
		return nil, wrap("load enrollments", err)
	}
	byID := make(map[uuid.UUID]studentsdb.Enrollment, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	var from studentsdb.Enrollment
	for i, it := range in.Items {
		e, ok := byID[it.EnrollmentID]
		if !ok {
			return nil, errInvalid(map[string]any{fmt.Sprintf("items[%d].enrollment_id", i): "enrollment not found"})
		}
		if e.Status != EnrollmentActive {
			return nil, ErrNotActive.WithDetails(map[string]any{fmt.Sprintf("items[%d].enrollment_id", i): "is " + e.Status})
		}
		if i == 0 {
			from = e
		} else if e.ClassID != from.ClassID || e.AcademicYearID != from.AcademicYearID {
			return nil, errInvalid(map[string]any{"items": "all enrollments must be from the same class and academic year"})
		}
	}
	if in.ToAcademicYearID == from.AcademicYearID {
		return nil, errInvalid(map[string]any{"to_academic_year_id": "must be a different academic year"})
	}

	// 2. Work out the target class (default: next by numeric level).
	toClassID, err := s.targetClass(ctx, from.ClassID, in.ToClassID)
	if err != nil {
		return nil, err
	}
	place, err := s.resolvePlacement(ctx, Placement{AcademicYearID: &in.ToAcademicYearID, ClassID: toClassID, SectionID: in.ToSectionID}, "to_")
	if err != nil {
		return nil, err
	}

	// 3. Nobody may already be enrolled in the target year.
	studentIDs := make([]uuid.UUID, len(in.Items))
	for i, it := range in.Items {
		studentIDs[i] = byID[it.EnrollmentID].StudentID
	}
	already, err := s.repo.q.ListStudentsEnrolledInYear(ctx, studentsdb.ListStudentsEnrolledInYearParams{
		StudentIds: studentIDs, AcademicYearID: place.Year.ID, SchoolID: sid,
	})
	if err != nil {
		return nil, wrap("check target year", err)
	}
	if len(already) > 0 {
		return nil, httpx.NewError(409, "already_enrolled", "some students are already enrolled in the target year").
			WithDetails(map[string]any{"student_ids": already})
	}

	// 4. Assign rolls and check for collisions before touching the DB.
	takenRows, err := s.repo.q.ListTakenRolls(ctx, studentsdb.ListTakenRollsParams{AcademicYearID: place.Year.ID, SectionID: place.Section.ID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list taken rolls", err)
	}
	rolls, err := assignRolls(in, byID, takenRows)
	if err != nil {
		return nil, err
	}

	// 5. Write everything in one transaction.
	created := make([]uuid.UUID, 0, len(in.Items))
	err = s.repo.inTx(ctx, func(q *studentsdb.Queries) error {
		for i, it := range in.Items {
			src := byID[it.EnrollmentID]
			p := place
			p.Roll = rolls[i]
			e, err := s.insertEnrollment(ctx, q, sid, src.StudentID, p, &src.ID, fmt.Sprintf("items[%d].roll", i))
			if err != nil {
				return err
			}
			if err := q.SetEnrollmentStatus(ctx, studentsdb.SetEnrollmentStatusParams{ID: src.ID, SchoolID: sid, Status: EnrollmentPromoted}); err != nil {
				return wrap("mark promoted", err)
			}
			created = append(created, e.ID)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	out := make([]Enrollment, len(created))
	for i, id := range created {
		if out[i], err = s.GetEnrollment(ctx, id); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// targetClass returns the explicit class or the next class by numeric level.
func (s *service) targetClass(ctx context.Context, fromClassID uuid.UUID, explicit *uuid.UUID) (uuid.UUID, error) {
	if explicit != nil {
		return *explicit, nil
	}
	list, _, err := s.academics.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return uuid.Nil, err
	}
	// ListClasses is ordered by numeric_level, so the first class after the
	// current one is the next grade.
	idx := slices.IndexFunc(list, func(c academics.Class) bool { return c.ID == fromClassID })
	if idx < 0 || idx == len(list)-1 {
		return uuid.Nil, errInvalid(map[string]any{"to_class_id": "there is no next class; choose the class explicitly"})
	}
	return list[idx+1].ID, nil
}

// assignRolls returns one roll per item according to the roll mode and makes
// sure no roll collides with another item or an existing enrollment.
func assignRolls(in PromotionInput, byID map[uuid.UUID]studentsdb.Enrollment, taken []int32) ([]int, error) {
	used := make(map[int]bool, len(taken)+len(in.Items))
	for _, r := range taken {
		used[int(r)] = true
	}
	rolls := make([]int, len(in.Items))
	next := 1
	for i, it := range in.Items {
		var r int
		switch in.RollMode {
		case RollKeep:
			r = int(byID[it.EnrollmentID].Roll)
		case RollManual:
			r = *it.Roll
		case RollSequential:
			for used[next] {
				next++
			}
			r = next
		}
		if used[r] {
			return nil, errRollTaken(fmt.Sprintf("items[%d].roll", i), r)
		}
		used[r] = true
		rolls[i] = r
	}
	return rolls, nil
}

func (s *service) ListRoster(ctx context.Context, sectionID, academicYearID uuid.UUID) ([]RosterEntry, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListSectionRoster(ctx, studentsdb.ListSectionRosterParams{
		SchoolID: sid, SectionID: sectionID, AcademicYearID: academicYearID,
	})
	if err != nil {
		return nil, wrap("list roster", err)
	}
	out := make([]RosterEntry, len(rows))
	for i, r := range rows {
		out[i] = RosterEntry{
			EnrollmentID: r.EnrollmentID, StudentID: r.StudentID, StudentCode: r.StudentCode,
			FullName: r.FullName, FullNameBn: r.FullNameBn, Roll: int(r.Roll),
		}
	}
	return out, nil
}

func (s *service) DescribeEnrollments(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]EnrollmentInfo, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[uuid.UUID]EnrollmentInfo, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.repo.q.DescribeEnrollments(ctx, studentsdb.DescribeEnrollmentsParams{Ids: ids, SchoolID: sid})
	if err != nil {
		return nil, wrap("describe enrollments", err)
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		info := EnrollmentInfo{
			EnrollmentID: r.EnrollmentID, StudentID: r.StudentID, StudentCode: r.StudentCode, FullName: r.FullName,
			FullNameBn: r.FullNameBn, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID, SectionID: r.SectionID,
			Roll: int(r.Roll), Status: r.Status,
		}
		if c, ok := cat.classes[r.ClassID]; ok {
			info.ClassName = c.Name
		}
		if sec, ok := cat.sections[r.SectionID]; ok {
			info.SectionName = sec.Name
		}
		out[r.EnrollmentID] = info
	}
	return out, nil
}

// SectionInUse reports whether any enrollment uses the section. The
// academics module calls this before deleting a section.
func (s *service) SectionInUse(ctx context.Context, sectionID uuid.UUID) (bool, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return false, err
	}
	n, err := s.repo.q.CountEnrollmentsInSection(ctx, studentsdb.CountEnrollmentsInSectionParams{SectionID: sectionID, SchoolID: sid})
	if err != nil {
		return false, wrap("count enrollments in section", err)
	}
	return n > 0, nil
}

// AcademicYearInUse reports whether any enrollment uses the year.
func (s *service) AcademicYearInUse(ctx context.Context, yearID uuid.UUID) (bool, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return false, err
	}
	n, err := s.repo.q.CountEnrollmentsInYear(ctx, studentsdb.CountEnrollmentsInYearParams{AcademicYearID: yearID, SchoolID: sid})
	if err != nil {
		return false, wrap("count enrollments in year", err)
	}
	return n > 0, nil
}
