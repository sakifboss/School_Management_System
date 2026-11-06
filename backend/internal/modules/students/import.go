package students

import (
	"bufio"
	"cmp"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students/studentsdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// MaxImportRows caps one CSV upload.
const MaxImportRows = 2000

var (
	requiredColumns = []string{"full_name", "gender", "class", "section", "roll", "guardian_name", "guardian_phone"}
	optionalColumns = []string{
		"student_code", "full_name_bn", "date_of_birth", "blood_group", "religion", "birth_registration_no",
		"phone", "present_address", "admission_date", "guardian_relation",
	}
)

// ImportColumns lists every column the CSV may contain (for docs/templates).
func ImportColumns() []string {
	return append(append([]string{}, requiredColumns...), optionalColumns...)
}

// RowError is one problem in one CSV row. Row is the spreadsheet row number
// (the header is row 1), so users can find it directly in Excel.
type RowError struct {
	Row     int    `json:"row"`
	Field   string `json:"field"`
	Message string `json:"message"`
}

// ImportResult summarizes an import or a dry run.
type ImportResult struct {
	TotalRows int
	ValidRows int
	Created   int
	DryRun    bool
	Errors    []RowError
}

// ImportOptions controls an import.
type ImportOptions struct {
	AcademicYearID *uuid.UUID // nil = the active year
	DryRun         bool       // validate only, write nothing
}

// importRow is one validated CSV row ready to insert.
type importRow struct {
	line     int
	code     string
	student  StudentInput
	guardian GuardianInput
	relation string
	place    resolvedPlacement
}

// ImportStudents admits many students from a CSV file. Every row is checked
// first; if ANY row has an error nothing is written and all errors are
// returned together, so the user can fix the file in one go.
func (s *service) ImportStudents(ctx context.Context, r io.Reader, opts ImportOptions) (ImportResult, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return ImportResult{}, err
	}
	header, records, err := readCSV(r)
	if err != nil {
		return ImportResult{}, err
	}

	res := ImportResult{TotalRows: len(records), DryRun: opts.DryRun}
	rows, rowErrs, err := s.validateImport(ctx, sid, header, records, opts)
	if err != nil {
		return ImportResult{}, err
	}
	res.Errors = rowErrs
	res.ValidRows = len(rows)
	if len(rowErrs) > 0 || opts.DryRun {
		return res, nil
	}

	err = s.repo.inTx(ctx, func(q *studentsdb.Queries) error {
		guardianByPhone := map[string]uuid.UUID{} // siblings in the same file share a guardian
		for _, row := range rows {
			code := row.code
			if code == "" {
				n, err := q.NextStudentCode(ctx, studentsdb.NextStudentCodeParams{SchoolID: sid, Year: int32(row.place.Year.StartDate.Year())})
				if err != nil {
					return wrap("next student code", err)
				}
				code = fmt.Sprintf("%d%04d", row.place.Year.StartDate.Year(), n)
			}
			st, err := s.insertStudent(ctx, q, sid, code, row.student)
			if err != nil {
				return fmt.Errorf("row %d: %w", row.line, err)
			}

			phone := NormalizePhone(row.guardian.Phone)
			gid, ok := guardianByPhone[phone]
			if !ok {
				// Unlike the admission form, CSV import reuses an existing
				// guardian with the same phone instead of refusing.
				g, err := q.GetGuardianByPhone(ctx, studentsdb.GetGuardianByPhoneParams{Phone: phone, SchoolID: sid})
				switch {
				case err == nil:
					gid = g.ID
				case isNotFound(err):
					g, err = s.createGuardian(ctx, q, sid, row.guardian, "")
					if err != nil {
						return fmt.Errorf("row %d: %w", row.line, err)
					}
					gid = g.ID
				default:
					return wrap("find guardian", err)
				}
				guardianByPhone[phone] = gid
			}
			if err := s.linkGuardian(ctx, q, sid, st.ID, GuardianLink{GuardianID: &gid, Relation: row.relation}, ""); err != nil {
				return fmt.Errorf("row %d: %w", row.line, err)
			}
			if _, err := s.insertEnrollment(ctx, q, sid, st.ID, row.place, nil, "roll"); err != nil {
				return fmt.Errorf("row %d: %w", row.line, err)
			}
			res.Created++
		}
		return nil
	})
	if err != nil {
		res.Created = 0
		return res, err
	}
	return res, nil
}

func readCSV(r io.Reader) ([]string, [][]string, error) {
	br := bufio.NewReader(r)
	// Excel saves UTF-8 CSVs with a byte-order mark; skip it.
	if b, err := br.Peek(3); err == nil && string(b) == "\xEF\xBB\xBF" {
		_, _ = br.Discard(3)
	}
	cr := csv.NewReader(br)
	cr.FieldsPerRecord = -1 // tolerate ragged rows; we check fields ourselves
	cr.TrimLeadingSpace = true

	header, err := cr.Read()
	if errors.Is(err, io.EOF) {
		return nil, nil, errInvalid(map[string]any{"file": "the file is empty"})
	}
	if err != nil {
		return nil, nil, errInvalid(map[string]any{"file": "not a valid CSV file"})
	}
	for i := range header {
		header[i] = strings.ToLower(strings.TrimSpace(header[i]))
	}
	known := map[string]bool{}
	for _, c := range ImportColumns() {
		known[c] = true
	}
	present := map[string]bool{}
	for _, h := range header {
		if !known[h] {
			return nil, nil, errInvalid(map[string]any{"file": fmt.Sprintf("unknown column %q", h)})
		}
		present[h] = true
	}
	var missing []string
	for _, c := range requiredColumns {
		if !present[c] {
			missing = append(missing, c)
		}
	}
	if len(missing) > 0 {
		return nil, nil, errInvalid(map[string]any{"file": "missing column(s): " + strings.Join(missing, ", ")})
	}

	var records [][]string
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, nil, errInvalid(map[string]any{"file": "not a valid CSV file: " + err.Error()})
		}
		if isBlank(rec) {
			continue
		}
		records = append(records, rec)
		if len(records) > MaxImportRows {
			return nil, nil, errInvalid(map[string]any{"file": fmt.Sprintf("at most %d rows per file", MaxImportRows)})
		}
	}
	if len(records) == 0 {
		return nil, nil, errInvalid(map[string]any{"file": "the file has no data rows"})
	}
	return header, records, nil
}

func isBlank(rec []string) bool {
	for _, f := range rec {
		if strings.TrimSpace(f) != "" {
			return false
		}
	}
	return true
}

// validateImport checks every row and returns the valid rows plus all errors.
func (s *service) validateImport(ctx context.Context, sid uuid.UUID, header []string, records [][]string, opts ImportOptions) ([]importRow, []RowError, error) {
	year, err := s.resolveYear(ctx, opts.AcademicYearID)
	if err != nil {
		return nil, nil, err
	}
	cat, err := s.loadCatalog(ctx)
	if err != nil {
		return nil, nil, err
	}
	type sectionKey struct{ class, section string }
	sections := map[sectionKey]resolvedPlacement{}
	for _, c := range cat.classes {
		for _, sec := range c.Sections {
			sections[sectionKey{strings.ToLower(c.Name), strings.ToLower(sec.Name)}] = resolvedPlacement{Year: year, Class: c, Section: sec}
		}
	}

	var (
		rows      []importRow
		errs      []RowError
		takenRoll = map[uuid.UUID]map[int]int{} // section -> roll -> first row using it
		codeRow   = map[string]int{}
	)
	addErr := func(line int, field, msg string) {
		errs = append(errs, RowError{Row: line, Field: field, Message: msg})
	}

	for i, rec := range records {
		line := i + 2 // header is row 1
		get := func(col string) string {
			for j, h := range header {
				if h == col && j < len(rec) {
					return strings.TrimSpace(rec[j])
				}
			}
			return ""
		}
		before := len(errs)

		in := StudentInput{
			FullName: get("full_name"), FullNameBn: get("full_name_bn"), Gender: strings.ToLower(get("gender")),
			BloodGroup: strings.ToUpper(get("blood_group")), Religion: get("religion"),
			BirthRegistrationNo: get("birth_registration_no"), Phone: get("phone"), PresentAddress: get("present_address"),
		}
		if v := get("date_of_birth"); v != "" {
			if t, err := time.Parse(time.DateOnly, v); err != nil {
				addErr(line, "date_of_birth", "must look like 2014-03-15")
			} else {
				in.DateOfBirth = &t
			}
		}
		if v := get("admission_date"); v != "" {
			if t, err := time.Parse(time.DateOnly, v); err != nil {
				addErr(line, "admission_date", "must look like 2026-01-10")
			} else {
				in.AdmissionDate = &t
			}
		}
		if err := validateStudent(in, ""); err != nil {
			for f, m := range httpx.AsAppError(err).Details {
				addErr(line, f, fmt.Sprint(m))
			}
		}

		g := GuardianInput{FullName: get("guardian_name"), Phone: get("guardian_phone")}
		for f, m := range validateGuardianInput(g, "guardian_") {
			addErr(line, strings.Replace(f, "guardian_full_name", "guardian_name", 1), fmt.Sprint(m))
		}
		relation := strings.ToLower(get("guardian_relation"))
		if relation == "" {
			relation = "guardian"
		}
		if !relations[relation] {
			addErr(line, "guardian_relation", "must be one of: father mother guardian brother sister uncle aunt grandparent other")
		}

		place, ok := sections[sectionKey{strings.ToLower(get("class")), strings.ToLower(get("section"))}]
		if !ok {
			addErr(line, "section", fmt.Sprintf("no section %q in class %q", get("section"), get("class")))
		}
		roll, err := strconv.Atoi(get("roll"))
		if err != nil || roll < 1 {
			addErr(line, "roll", "must be a whole number, 1 or more")
		}
		if ok && roll > 0 {
			if takenRoll[place.Section.ID] == nil {
				takenRoll[place.Section.ID], err = s.takenRolls(ctx, sid, year.ID, place.Section.ID)
				if err != nil {
					return nil, nil, err
				}
			}
			switch first := takenRoll[place.Section.ID][roll]; {
			case first == -1:
				addErr(line, "roll", fmt.Sprintf("roll %d is already used in this section", roll))
			case first > 0:
				addErr(line, "roll", fmt.Sprintf("roll %d is also used on row %d", roll, first))
			default:
				takenRoll[place.Section.ID][roll] = line
			}
			place.Roll = roll
		}

		code := get("student_code")
		if code != "" {
			if first, dup := codeRow[code]; dup {
				addErr(line, "student_code", fmt.Sprintf("also used on row %d", first))
			} else {
				codeRow[code] = line
			}
		}

		if len(errs) == before {
			rows = append(rows, importRow{line: line, code: code, student: in, guardian: g, relation: relation, place: place})
		}
	}

	// Admission numbers already in the database.
	if len(codeRow) > 0 {
		codes := make([]string, 0, len(codeRow))
		for c := range codeRow {
			codes = append(codes, c)
		}
		existing, err := s.repo.q.ListExistingStudentCodes(ctx, studentsdb.ListExistingStudentCodesParams{Codes: codes, SchoolID: sid})
		if err != nil {
			return nil, nil, wrap("check student codes", err)
		}
		for _, c := range existing {
			addErr(codeRow[c], "student_code", "is already used by another student")
		}
	}
	sortRowErrors(errs)
	// Keep only rows without any error (the DB code check above can flag rows
	// that passed the per-row checks), so valid_rows counts the good rows of a
	// file with mistakes. The caller still writes nothing while errs is non-empty.
	bad := make(map[int]bool, len(errs))
	for _, e := range errs {
		bad[e.Row] = true
	}
	valid := rows[:0]
	for _, r := range rows {
		if !bad[r.line] {
			valid = append(valid, r)
		}
	}
	return valid, errs, nil
}

// takenRolls marks rolls already used in the DB with -1.
func (s *service) takenRolls(ctx context.Context, sid, yearID, sectionID uuid.UUID) (map[int]int, error) {
	rolls, err := s.repo.q.ListTakenRolls(ctx, studentsdb.ListTakenRollsParams{AcademicYearID: yearID, SectionID: sectionID, SchoolID: sid})
	if err != nil {
		return nil, wrap("list taken rolls", err)
	}
	m := make(map[int]int, len(rolls))
	for _, r := range rolls {
		m[int(r)] = -1
	}
	return m, nil
}

func (s *service) resolveYear(ctx context.Context, id *uuid.UUID) (academics.AcademicYear, error) {
	if id == nil {
		y, err := s.academics.GetActiveAcademicYear(ctx)
		if err != nil {
			return academics.AcademicYear{}, err
		}
		return y, nil
	}
	y, err := s.academics.GetAcademicYear(ctx, *id)
	if err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return academics.AcademicYear{}, errInvalid(map[string]any{"academic_year_id": "academic year not found"})
		}
		return academics.AcademicYear{}, err
	}
	return y, nil
}

// sortRowErrors orders errors by row then field, for stable output.
func sortRowErrors(errs []RowError) {
	slices.SortStableFunc(errs, func(a, b RowError) int {
		if c := cmp.Compare(a.Row, b.Row); c != 0 {
			return c
		}
		return cmp.Compare(a.Field, b.Field)
	})
}
