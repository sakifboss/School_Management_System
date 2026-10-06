package attendance

import (
	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

type recordBody struct {
	EnrollmentID string `json:"enrollment_id" validate:"required,uuid"`
	Status       string `json:"status" validate:"required,oneof=present absent late leave"`
	Remarks      string `json:"remarks" validate:"max=200"`
}

type markRequest struct {
	Date    *httpx.Date  `json:"date"` // defaults to today (Asia/Dhaka)
	Records []recordBody `json:"records" validate:"required,min=1,max=300,dive"`
}

func (r markRequest) records() []RecordInput {
	out := make([]RecordInput, len(r.Records))
	for i, rec := range r.Records {
		out[i] = RecordInput{EnrollmentID: uuid.MustParse(rec.EnrollmentID), Status: rec.Status, Remarks: rec.Remarks}
	}
	return out
}

// countsDTO is shared by every report. percentage is null when there is
// nothing to measure (see Percentage).
type countsDTO struct {
	Present    int      `json:"present"`
	Absent     int      `json:"absent"`
	Late       int      `json:"late"`
	Leave      int      `json:"leave"`
	Marked     int      `json:"marked"`
	Percentage *float64 `json:"percentage"`
}

func toCountsDTO(c Counts) countsDTO {
	d := countsDTO{Present: c.Present, Absent: c.Absent, Late: c.Late, Leave: c.Leave, Marked: c.Marked()}
	if pct, ok := Percentage(c); ok {
		d.Percentage = &pct
	}
	return d
}

type entryResponse struct {
	EnrollmentID uuid.UUID `json:"enrollment_id"`
	StudentID    uuid.UUID `json:"student_id"`
	StudentCode  string    `json:"student_code"`
	FullName     string    `json:"full_name"`
	FullNameBn   string    `json:"full_name_bn"`
	Roll         int       `json:"roll"`
	Status       *string   `json:"status"`
	Remarks      string    `json:"remarks"`
}

type registerResponse struct {
	Date           httpx.Date      `json:"date"`
	AcademicYearID uuid.UUID       `json:"academic_year_id"`
	ClassID        uuid.UUID       `json:"class_id"`
	ClassName      string          `json:"class_name"`
	SectionID      uuid.UUID       `json:"section_id"`
	SectionName    string          `json:"section_name"`
	Editable       bool            `json:"editable"`
	Summary        countsDTO       `json:"summary"`
	Unmarked       int             `json:"unmarked"`
	Entries        []entryResponse `json:"entries"`
}

func toRegisterResponse(r Register) registerResponse {
	out := registerResponse{
		Date: httpx.NewDate(r.Date), AcademicYearID: r.AcademicYearID, ClassID: r.ClassID, ClassName: r.ClassName,
		SectionID: r.SectionID, SectionName: r.SectionName, Editable: r.Editable, Summary: toCountsDTO(r.Counts),
		Unmarked: r.Unmarked, Entries: make([]entryResponse, len(r.Entries)),
	}
	for i, e := range r.Entries {
		out.Entries[i] = entryResponse{
			EnrollmentID: e.EnrollmentID, StudentID: e.StudentID, StudentCode: e.StudentCode,
			FullName: e.FullName, FullNameBn: e.FullNameBn, Roll: e.Roll, Status: e.Status, Remarks: e.Remarks,
		}
	}
	return out
}

type dailyRowResponse struct {
	ClassID     uuid.UUID `json:"class_id"`
	ClassName   string    `json:"class_name"`
	SectionID   uuid.UUID `json:"section_id"`
	SectionName string    `json:"section_name"`
	Enrolled    int       `json:"enrolled"`
	Unmarked    int       `json:"unmarked"`
	countsDTO
}

type dailyReportResponse struct {
	Date  httpx.Date         `json:"date"`
	Data  []dailyRowResponse `json:"data"`
	Total countsDTO          `json:"total"`
}

func toDailyReportResponse(date httpx.Date, rows []DailyRow) dailyReportResponse {
	out := dailyReportResponse{Date: date, Data: make([]dailyRowResponse, len(rows))}
	var total Counts
	for i, r := range rows {
		out.Data[i] = dailyRowResponse{
			ClassID: r.ClassID, ClassName: r.ClassName, SectionID: r.SectionID, SectionName: r.SectionName,
			Enrolled: r.Enrolled, Unmarked: r.Unmarked, countsDTO: toCountsDTO(r.Counts),
		}
		total = total.Add(r.Counts)
	}
	out.Total = toCountsDTO(total)
	return out
}

type monthlyRowResponse struct {
	EnrollmentID uuid.UUID `json:"enrollment_id"`
	StudentCode  string    `json:"student_code"`
	FullName     string    `json:"full_name"`
	FullNameBn   string    `json:"full_name_bn"`
	Roll         int       `json:"roll"`
	countsDTO
}

type monthlyReportResponse struct {
	Month       string               `json:"month"` // YYYY-MM
	ClassName   string               `json:"class_name"`
	SectionID   uuid.UUID            `json:"section_id"`
	SectionName string               `json:"section_name"`
	Data        []monthlyRowResponse `json:"data"`
}

func toMonthlyReportResponse(r MonthlyReport) monthlyReportResponse {
	out := monthlyReportResponse{
		Month: r.Month.Format("2006-01"), ClassName: r.ClassName, SectionID: r.SectionID, SectionName: r.SectionName,
		Data: make([]monthlyRowResponse, len(r.Rows)),
	}
	for i, row := range r.Rows {
		out.Data[i] = monthlyRowResponse{
			EnrollmentID: row.EnrollmentID, StudentCode: row.StudentCode, FullName: row.FullName,
			FullNameBn: row.FullNameBn, Roll: row.Roll, countsDTO: toCountsDTO(row.Counts),
		}
	}
	return out
}

type dayResponse struct {
	Date    httpx.Date `json:"date"`
	Status  string     `json:"status"`
	Remarks string     `json:"remarks"`
}

type studentAttendanceResponse struct {
	EnrollmentID uuid.UUID     `json:"enrollment_id"`
	From         httpx.Date    `json:"from"`
	To           httpx.Date    `json:"to"`
	Summary      countsDTO     `json:"summary"`
	Days         []dayResponse `json:"days"`
}

func toStudentAttendanceResponse(a StudentAttendance) studentAttendanceResponse {
	out := studentAttendanceResponse{
		EnrollmentID: a.EnrollmentID, From: httpx.NewDate(a.From), To: httpx.NewDate(a.To),
		Summary: toCountsDTO(a.Counts), Days: make([]dayResponse, len(a.Days)),
	}
	for i, d := range a.Days {
		out.Days[i] = dayResponse{Date: httpx.NewDate(d.Date), Status: d.Status, Remarks: d.Remarks}
	}
	return out
}
