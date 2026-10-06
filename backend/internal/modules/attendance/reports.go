package attendance

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance/attendancedb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// DailyReport summarizes every section (optionally of one class) for a day.
// Teachers only get their own sections.
func (s *service) DailyReport(ctx context.Context, date time.Time, classID *uuid.UUID) ([]DailyRow, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	date = dateOnly(date)
	y, err := s.yearFor(ctx, date)
	if err != nil {
		return nil, err
	}
	classes, _, err := s.academics.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return nil, err
	}
	all, allowed, err := s.scope.AllowedSections(ctx)
	if err != nil {
		return nil, err
	}

	var rows []DailyRow
	var sectionIDs []uuid.UUID
	for _, c := range classes {
		if classID != nil && c.ID != *classID {
			continue
		}
		for _, sec := range c.Sections {
			if !all && !containsID(allowed, sec.ID) {
				continue
			}
			roster, err := s.students.ListRoster(ctx, sec.ID, y.ID)
			if err != nil {
				return nil, err
			}
			rows = append(rows, DailyRow{ClassID: c.ID, ClassName: c.Name, SectionID: sec.ID, SectionName: sec.Name, Enrolled: len(roster)})
			sectionIDs = append(sectionIDs, sec.ID)
		}
	}
	if len(rows) == 0 {
		return []DailyRow{}, nil
	}

	counts, err := s.repo.q.CountByStatusForDay(ctx, attendancedb.CountByStatusForDayParams{SchoolID: sid, Date: date, SectionIds: sectionIDs})
	if err != nil {
		return nil, wrap("count attendance", err)
	}
	bySection := map[uuid.UUID]*Counts{}
	for i := range rows {
		bySection[rows[i].SectionID] = &rows[i].Counts
	}
	for _, c := range counts {
		bySection[c.SectionID].Inc(c.Status, int(c.N))
	}
	for i := range rows {
		rows[i].Unmarked = max(rows[i].Enrolled-rows[i].Counts.Marked(), 0)
	}
	return rows, nil
}

// MonthlyReport totals each current student of the section for a month.
func (s *service) MonthlyReport(ctx context.Context, sectionID uuid.UUID, month time.Time) (MonthlyReport, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return MonthlyReport{}, err
	}
	first := time.Date(month.Year(), month.Month(), 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 1, -1)

	sec, cl, err := s.section(ctx, sectionID)
	if err != nil {
		return MonthlyReport{}, err
	}
	y, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		return MonthlyReport{}, err
	}
	roster, err := s.students.ListRoster(ctx, sectionID, y.ID)
	if err != nil {
		return MonthlyReport{}, err
	}
	counts, err := s.repo.q.CountByStatusForRange(ctx, attendancedb.CountByStatusForRangeParams{
		SchoolID: sid, SectionID: sectionID, FromDate: first, ToDate: last,
	})
	if err != nil {
		return MonthlyReport{}, wrap("count attendance", err)
	}
	byEnrollment := map[uuid.UUID]*Counts{}
	rep := MonthlyReport{Month: first, ClassName: cl.Name, SectionID: sec.ID, SectionName: sec.Name, Rows: make([]MonthlyRow, len(roster))}
	for i, st := range roster {
		rep.Rows[i] = MonthlyRow{EnrollmentID: st.EnrollmentID, StudentCode: st.StudentCode, FullName: st.FullName, FullNameBn: st.FullNameBn, Roll: st.Roll}
		byEnrollment[st.EnrollmentID] = &rep.Rows[i].Counts
	}
	for _, c := range counts {
		if dst, ok := byEnrollment[c.EnrollmentID]; ok { // students who left are skipped
			dst.Inc(c.Status, int(c.N))
		}
	}
	return rep, nil
}

// StudentAttendance lists one enrollment's records between from and to.
// The students module's GetEnrollment applies the section scope.
func (s *service) StudentAttendance(ctx context.Context, enrollmentID uuid.UUID, from, to time.Time) (StudentAttendance, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return StudentAttendance{}, err
	}
	from, to = dateOnly(from), dateOnly(to)
	if to.Before(from) {
		return StudentAttendance{}, errInvalid(map[string]any{"to": "must not be before from"})
	}
	if to.Sub(from) > 366*24*time.Hour {
		return StudentAttendance{}, errInvalid(map[string]any{"to": "range can be at most one year"})
	}
	if _, err := s.students.GetEnrollment(ctx, enrollmentID); err != nil {
		return StudentAttendance{}, err
	}
	rows, err := s.repo.q.ListEnrollmentRange(ctx, attendancedb.ListEnrollmentRangeParams{
		SchoolID: sid, EnrollmentID: enrollmentID, FromDate: from, ToDate: to,
	})
	if err != nil {
		return StudentAttendance{}, wrap("list attendance", err)
	}
	out := StudentAttendance{EnrollmentID: enrollmentID, From: from, To: to, Days: make([]Day, len(rows))}
	for i, r := range rows {
		out.Days[i] = Day{Date: r.Date, Status: r.Status, Remarks: r.Remarks}
		out.Counts.Inc(r.Status, 1)
	}
	return out, nil
}
