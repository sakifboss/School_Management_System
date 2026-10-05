package staff

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff/staffdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// yearID resolves an optional year to the given one or the active year.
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

// section returns the section and its class, or a 422 on field.
func (s *service) section(ctx context.Context, sectionID uuid.UUID, field string) (academics.Section, academics.Class, error) {
	sec, err := s.academics.GetSection(ctx, sectionID)
	if err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return sec, academics.Class{}, errInvalid(map[string]any{field: "section not found"})
		}
		return sec, academics.Class{}, err
	}
	cl, err := s.academics.GetClass(ctx, sec.ClassID)
	if err != nil {
		return sec, cl, err
	}
	return sec, cl, nil
}

// teacher returns an active staff member who can teach (teacher or admin type).
func (s *service) teacher(ctx context.Context, q *staffdb.Queries, sid, staffID uuid.UUID, field string) (staffdb.Staff, error) {
	st, err := q.GetStaff(ctx, staffdb.GetStaffParams{ID: staffID, SchoolID: sid})
	if isNotFound(err) {
		return st, errInvalid(map[string]any{field: "staff member not found"})
	}
	if err != nil {
		return st, wrap("get staff", err)
	}
	if st.StaffType != TypeTeacher && st.StaffType != TypeAdmin {
		return st, errInvalid(map[string]any{field: "only teachers (or admin staff) can be assigned"})
	}
	if st.Status != StatusActive {
		return st, errInvalid(map[string]any{field: "staff member is not active"})
	}
	return st, nil
}

func (s *service) ListAssignments(ctx context.Context, f AssignmentFilter) ([]Assignment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	yid, err := s.yearID(ctx, f.AcademicYearID)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListAssignments(ctx, staffdb.ListAssignmentsParams{
		SchoolID: sid, AcademicYearID: yid, StaffID: f.StaffID, ClassID: f.ClassID, SectionID: f.SectionID,
	})
	if err != nil {
		return nil, wrap("list assignments", err)
	}
	return s.describeAssignments(ctx, sid, rows)
}

func (s *service) describeAssignments(ctx context.Context, sid uuid.UUID, rows []staffdb.TeacherSubjectAssignment) ([]Assignment, error) {
	out := make([]Assignment, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.StaffID
	}
	names, err := s.staffNames(ctx, sid, ids)
	if err != nil {
		return nil, err
	}
	for i, r := range rows {
		sub := cat.subjects[r.SubjectID]
		out[i] = Assignment{
			ID: r.ID, StaffID: r.StaffID, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID,
			SectionID: r.SectionID, SubjectID: r.SubjectID, StaffName: names[r.StaffID],
			ClassName: cat.classes[r.ClassID], SectionName: cat.sections[r.SectionID],
			SubjectCode: sub.Code, SubjectName: sub.Name,
		}
	}
	return out, nil
}

// staffNames loads the names of the given staff (duplicates are fine).
func (s *service) staffNames(ctx context.Context, sid uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	rows, err := s.repo.q.GetStaffByIDs(ctx, staffdb.GetStaffByIDsParams{Ids: ids, SchoolID: sid})
	if err != nil {
		return nil, wrap("load staff names", err)
	}
	m := make(map[uuid.UUID]string, len(rows))
	for _, r := range rows {
		m[r.ID] = r.FullName
	}
	return m, nil
}

func (s *service) CreateAssignment(ctx context.Context, in AssignmentInput) (Assignment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Assignment{}, err
	}
	yid, err := s.yearID(ctx, in.AcademicYearID)
	if err != nil {
		return Assignment{}, err
	}
	sec, cl, err := s.section(ctx, in.SectionID, "section_id")
	if err != nil {
		return Assignment{}, err
	}
	if err := s.subjectInClass(ctx, cl.ID, in.SubjectID, "subject_id"); err != nil {
		return Assignment{}, err
	}
	if _, err := s.teacher(ctx, s.repo.q, sid, in.StaffID, "staff_id"); err != nil {
		return Assignment{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Assignment{}, err
	}
	r, err := s.repo.q.CreateAssignment(ctx, staffdb.CreateAssignmentParams{
		ID: id, SchoolID: sid, StaffID: in.StaffID, AcademicYearID: yid, ClassID: cl.ID, SectionID: sec.ID, SubjectID: in.SubjectID,
	})
	if err != nil {
		return Assignment{}, mapWriteErr("create assignment", err)
	}
	list, err := s.describeAssignments(ctx, sid, []staffdb.TeacherSubjectAssignment{r})
	if err != nil {
		return Assignment{}, err
	}
	return list[0], nil
}

func (s *service) subjectInClass(ctx context.Context, classID, subjectID uuid.UUID, field string) error {
	subs, err := s.academics.ListClassSubjects(ctx, classID)
	if err != nil {
		return err
	}
	for _, cs := range subs {
		if cs.Subject.ID == subjectID {
			return nil
		}
	}
	return errInvalid(map[string]any{field: "this subject is not taught in the section's class"})
}

func (s *service) DeleteAssignment(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	n, err := s.repo.q.DeleteAssignment(ctx, staffdb.DeleteAssignmentParams{ID: id, SchoolID: sid})
	if err != nil {
		return wrap("delete assignment", err)
	}
	if n == 0 {
		return ErrAssignmentNotFound
	}
	return nil
}

// SetSectionAssignments replaces the subject->teacher matrix of one section
// for a year in one transaction. Subjects not listed (or with no staff) end
// up unassigned.
func (s *service) SetSectionAssignments(ctx context.Context, sectionID uuid.UUID, yearID *uuid.UUID, items []SectionSubjectTeacher) ([]Assignment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return nil, err
	}
	sec, cl, err := s.section(ctx, sectionID, "section_id")
	if err != nil {
		return nil, err
	}
	classSubjects, err := s.academics.ListClassSubjects(ctx, cl.ID)
	if err != nil {
		return nil, err
	}
	inClass := map[uuid.UUID]bool{}
	for _, cs := range classSubjects {
		inClass[cs.Subject.ID] = true
	}
	seen := map[uuid.UUID]bool{}
	for i, it := range items {
		f := fmt.Sprintf("items[%d].subject_id", i)
		if !inClass[it.SubjectID] {
			return nil, errInvalid(map[string]any{f: "this subject is not taught in the section's class"})
		}
		if seen[it.SubjectID] {
			return nil, errInvalid(map[string]any{f: "is listed twice"})
		}
		seen[it.SubjectID] = true
	}

	var created []staffdb.TeacherSubjectAssignment
	err = s.repo.inTx(ctx, func(q *staffdb.Queries) error {
		if err := q.DeleteSectionAssignments(ctx, staffdb.DeleteSectionAssignmentsParams{AcademicYearID: yid, SectionID: sec.ID, SchoolID: sid}); err != nil {
			return wrap("clear section assignments", err)
		}
		for i, it := range items {
			if it.StaffID == nil {
				continue
			}
			if _, err := s.teacher(ctx, q, sid, *it.StaffID, fmt.Sprintf("items[%d].staff_id", i)); err != nil {
				return err
			}
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			r, err := q.CreateAssignment(ctx, staffdb.CreateAssignmentParams{
				ID: id, SchoolID: sid, StaffID: *it.StaffID, AcademicYearID: yid, ClassID: cl.ID, SectionID: sec.ID, SubjectID: it.SubjectID,
			})
			if err != nil {
				return mapWriteErr("create assignment", err)
			}
			created = append(created, r)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.describeAssignments(ctx, sid, created)
}

// --------------------------------------------------------- class teachers

func (s *service) ListClassTeachers(ctx context.Context, yearID *uuid.UUID) ([]ClassTeacher, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListClassTeachers(ctx, staffdb.ListClassTeachersParams{SchoolID: sid, AcademicYearID: yid})
	if err != nil {
		return nil, wrap("list class teachers", err)
	}
	return s.describeClassTeachers(ctx, sid, rows)
}

func (s *service) describeClassTeachers(ctx context.Context, sid uuid.UUID, rows []staffdb.ClassTeacher) ([]ClassTeacher, error) {
	out := make([]ClassTeacher, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.StaffID
	}
	names, err := s.staffNames(ctx, sid, ids)
	if err != nil {
		return nil, err
	}
	for i, r := range rows {
		out[i] = ClassTeacher{
			ID: r.ID, StaffID: r.StaffID, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID, SectionID: r.SectionID,
			StaffName: names[r.StaffID], ClassName: cat.classes[r.ClassID], SectionName: cat.sections[r.SectionID],
		}
	}
	return out, nil
}

// SetClassTeacher makes staffID the class teacher of the section (replacing
// any previous one for that year).
func (s *service) SetClassTeacher(ctx context.Context, sectionID, staffID uuid.UUID, yearID *uuid.UUID) (ClassTeacher, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return ClassTeacher{}, err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return ClassTeacher{}, err
	}
	sec, cl, err := s.section(ctx, sectionID, "section_id")
	if err != nil {
		return ClassTeacher{}, err
	}
	if _, err := s.teacher(ctx, s.repo.q, sid, staffID, "staff_id"); err != nil {
		return ClassTeacher{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return ClassTeacher{}, err
	}
	r, err := s.repo.q.UpsertClassTeacher(ctx, staffdb.UpsertClassTeacherParams{
		ID: id, SchoolID: sid, StaffID: staffID, AcademicYearID: yid, ClassID: cl.ID, SectionID: sec.ID,
	})
	if err != nil {
		return ClassTeacher{}, wrap("set class teacher", err)
	}
	list, err := s.describeClassTeachers(ctx, sid, []staffdb.ClassTeacher{r})
	if err != nil {
		return ClassTeacher{}, err
	}
	return list[0], nil
}

func (s *service) RemoveClassTeacher(ctx context.Context, sectionID uuid.UUID, yearID *uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return err
	}
	n, err := s.repo.q.DeleteClassTeacher(ctx, staffdb.DeleteClassTeacherParams{AcademicYearID: yid, SectionID: sectionID, SchoolID: sid})
	if err != nil {
		return wrap("remove class teacher", err)
	}
	if n == 0 {
		return httpx.NewError(404, "class_teacher_not_found", "this section has no class teacher")
	}
	return nil
}

// SectionInUse reports whether any assignment or class-teacher role uses the section.
func (s *service) SectionInUse(ctx context.Context, sectionID uuid.UUID) (bool, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return false, err
	}
	n, err := s.repo.q.CountSectionAssignments(ctx, staffdb.CountSectionAssignmentsParams{SectionID: sectionID, SchoolID: sid})
	if err != nil {
		return false, wrap("count section assignments", err)
	}
	return n > 0, nil
}
