package attendance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance/attendancedb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the attendance module's public API.
type Service interface {
	// Register returns a section's attendance for a day (all active students,
	// marked or not).
	Register(ctx context.Context, sectionID uuid.UUID, date time.Time) (Register, error)
	// Mark saves statuses for a section and day in one transaction.
	Mark(ctx context.Context, sectionID uuid.UUID, date time.Time, records []RecordInput) (Register, error)

	DailyReport(ctx context.Context, date time.Time, classID *uuid.UUID) ([]DailyRow, error)
	MonthlyReport(ctx context.Context, sectionID uuid.UUID, month time.Time) (MonthlyReport, error)
	StudentAttendance(ctx context.Context, enrollmentID uuid.UUID, from, to time.Time) (StudentAttendance, error)

	// Today is the current date in Asia/Dhaka.
	Today() time.Time
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	students  Students
	scope     Scope
	now       func() time.Time
}

// Option configures the service.
type Option func(*service)

// WithClock replaces time.Now (tests use a fixed day).
func WithClock(now func() time.Time) Option { return func(s *service) { s.now = now } }

// NewService builds the attendance service.
func NewService(pool *pgxpool.Pool, ac Academics, st Students, scope Scope, opts ...Option) Service {
	s := &service{
		repo: &repository{pool: pool, q: attendancedb.New(pool)}, academics: ac, students: st, scope: scope, now: time.Now,
	}
	for _, o := range opts {
		o(s)
	}
	return s
}

// dhaka is Asia/Dhaka; Bangladesh has no DST, so a fixed zone is a safe
// fallback when the tz database is missing (e.g. in a scratch container).
var dhaka = func() *time.Location {
	if loc, err := time.LoadLocation("Asia/Dhaka"); err == nil {
		return loc
	}
	return time.FixedZone("BDT", 6*60*60)
}()

// dateOnly drops the time of day, keeping the calendar date in UTC (the
// form pgx uses for DATE columns).
func dateOnly(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func (s *service) Today() time.Time { return dateOnly(s.now().In(dhaka)) }

// ------------------------------------------------------------- register

// section loads the section, its class and checks the caller may use it.
func (s *service) section(ctx context.Context, sectionID uuid.UUID) (academics.Section, academics.Class, error) {
	sec, err := s.academics.GetSection(ctx, sectionID)
	if err != nil {
		return sec, academics.Class{}, err // 404 section_not_found
	}
	all, ids, err := s.scope.AllowedSections(ctx)
	if err != nil {
		return sec, academics.Class{}, err
	}
	if !all && !containsID(ids, sectionID) {
		return sec, academics.Class{}, ErrSectionNotAssigned
	}
	cl, err := s.academics.GetClass(ctx, sec.ClassID)
	return sec, cl, err
}

// yearFor returns the active year and checks date falls inside it.
func (s *service) yearFor(ctx context.Context, date time.Time) (academics.AcademicYear, error) {
	y, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		return y, err
	}
	if date.Before(dateOnly(y.StartDate)) || date.After(dateOnly(y.EndDate)) {
		return y, errInvalid(map[string]any{"date": fmt.Sprintf("must be within the active academic year (%s to %s)",
			y.StartDate.Format(time.DateOnly), y.EndDate.Format(time.DateOnly))})
	}
	return y, nil
}

func (s *service) Register(ctx context.Context, sectionID uuid.UUID, date time.Time) (Register, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Register{}, err
	}
	date = dateOnly(date)
	sec, cl, err := s.section(ctx, sectionID)
	if err != nil {
		return Register{}, err
	}
	y, err := s.yearFor(ctx, date)
	if err != nil {
		return Register{}, err
	}
	roster, err := s.students.ListRoster(ctx, sectionID, y.ID)
	if err != nil {
		return Register{}, err
	}
	rows, err := s.repo.q.ListSectionDay(ctx, attendancedb.ListSectionDayParams{SchoolID: sid, SectionID: sectionID, Date: date})
	if err != nil {
		return Register{}, wrap("list attendance", err)
	}
	byEnrollment := make(map[uuid.UUID]attendancedb.StudentAttendance, len(rows))
	for _, r := range rows {
		byEnrollment[r.EnrollmentID] = r
	}

	reg := Register{
		Date: date, AcademicYearID: y.ID, ClassID: cl.ID, ClassName: cl.Name, SectionID: sec.ID, SectionName: sec.Name,
		Entries: make([]Entry, len(roster)), Editable: s.canEdit(ctx, date),
	}
	for i, st := range roster {
		e := Entry{
			EnrollmentID: st.EnrollmentID, StudentID: st.StudentID, StudentCode: st.StudentCode,
			FullName: st.FullName, FullNameBn: st.FullNameBn, Roll: st.Roll,
		}
		if r, ok := byEnrollment[st.EnrollmentID]; ok {
			status := r.Status
			e.Status, e.Remarks = &status, r.Remarks
			reg.Counts.Inc(r.Status, 1)
		} else {
			reg.Unmarked++
		}
		reg.Entries[i] = e
	}
	return reg, nil
}

// canEdit: today needs attendance:write; past days need attendance:edit_past.
// No principal means a trusted internal caller (seed, jobs).
func (s *service) canEdit(ctx context.Context, date time.Time) bool {
	p := auth.FromContext(ctx)
	if p == nil {
		return true
	}
	if date.Equal(s.Today()) {
		return p.Has(PermWrite)
	}
	return p.Has(PermEditPast)
}

// ----------------------------------------------------------------- mark

var validStatus = map[string]bool{StatusPresent: true, StatusAbsent: true, StatusLate: true, StatusLeave: true}

// Mark saves one section's attendance for a day.
//
//   - Today: any user with attendance:write who is assigned to the section.
//   - Past days: needs attendance:edit_past, and every change is written to
//     audit_logs (before/after per student) in the same transaction.
//   - Future days are refused.
func (s *service) Mark(ctx context.Context, sectionID uuid.UUID, date time.Time, records []RecordInput) (Register, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Register{}, err
	}
	date = dateOnly(date)
	today := s.Today()
	if date.After(today) {
		return Register{}, ErrFutureDate
	}
	past := date.Before(today)
	if past && !s.canEdit(ctx, date) {
		return Register{}, ErrPastEditForbidden
	}
	if len(records) == 0 {
		return Register{}, errInvalid(map[string]any{"records": "send at least one student"})
	}
	if _, _, err := s.section(ctx, sectionID); err != nil {
		return Register{}, err
	}
	y, err := s.yearFor(ctx, date)
	if err != nil {
		return Register{}, err
	}

	roster, err := s.students.ListRoster(ctx, sectionID, y.ID)
	if err != nil {
		return Register{}, err
	}
	inSection := make(map[uuid.UUID]bool, len(roster))
	for _, r := range roster {
		inSection[r.EnrollmentID] = true
	}
	seen := make(map[uuid.UUID]bool, len(records))
	for i, r := range records {
		f := fmt.Sprintf("records[%d]", i)
		switch {
		case !inSection[r.EnrollmentID]:
			return Register{}, errInvalid(map[string]any{f + ".enrollment_id": "is not an active student of this section"})
		case seen[r.EnrollmentID]:
			return Register{}, errInvalid(map[string]any{f + ".enrollment_id": "is listed twice"})
		case !validStatus[r.Status]:
			return Register{}, errInvalid(map[string]any{f + ".status": "must be one of: present absent late leave"})
		}
		seen[r.EnrollmentID] = true
	}

	var marker *uuid.UUID
	if p := auth.FromContext(ctx); p != nil {
		marker = &p.UserID
	}

	err = s.repo.inTx(ctx, func(q *attendancedb.Queries, tx pgx.Tx) error {
		existing, err := q.ListSectionDayForUpdate(ctx, attendancedb.ListSectionDayForUpdateParams{SchoolID: sid, SectionID: sectionID, Date: date})
		if err != nil {
			return wrap("lock attendance", err)
		}
		before := make(map[uuid.UUID]string, len(existing))
		for _, e := range existing {
			before[e.EnrollmentID] = e.Status
		}

		changedBefore := map[string]string{}
		changedAfter := map[string]string{}
		for _, r := range records {
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			if _, err := q.UpsertAttendance(ctx, attendancedb.UpsertAttendanceParams{
				ID: id, SchoolID: sid, EnrollmentID: r.EnrollmentID, AcademicYearID: y.ID, SectionID: sectionID,
				Date: date, Status: r.Status, Remarks: r.Remarks, MarkedBy: marker,
			}); err != nil {
				return wrap("save attendance", err)
			}
			if old, had := before[r.EnrollmentID]; !had || old != r.Status {
				key := r.EnrollmentID.String()
				if had {
					changedBefore[key] = old
				}
				changedAfter[key] = r.Status
			}
		}

		// Past-day edits by a person are audited (one row per save, listing
		// every change). System writes (seed, imports) have no actor and are
		// initial data, not edits.
		if past && marker != nil && len(changedAfter) > 0 {
			return audit.Record(ctx, tx, audit.Entry{
				Action: "attendance.edit_past", Entity: "attendance", EntityID: &sectionID,
				Before: map[string]any{"date": date.Format(time.DateOnly), "statuses": changedBefore},
				After:  map[string]any{"date": date.Format(time.DateOnly), "statuses": changedAfter},
			})
		}
		return nil
	})
	if err != nil {
		return Register{}, err
	}
	return s.Register(ctx, sectionID, date)
}

func containsID(ids []uuid.UUID, id uuid.UUID) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}
