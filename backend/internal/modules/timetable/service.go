package timetable

import (
	"context"
	"io"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable/timetabledb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Service is the timetable module's public API.
type Service interface {
	ListPeriods(ctx context.Context) ([]Period, error)
	CreatePeriod(ctx context.Context, in PeriodInput) (Period, error)
	UpdatePeriod(ctx context.Context, id uuid.UUID, in PeriodInput) (Period, error)
	DeletePeriod(ctx context.Context, id uuid.UUID) error

	ListRooms(ctx context.Context) ([]Room, error)
	CreateRoom(ctx context.Context, in RoomInput) (Room, error)
	UpdateRoom(ctx context.Context, id uuid.UUID, in RoomInput) (Room, error)
	DeleteRoom(ctx context.Context, id uuid.UUID) error

	// CreateEntry puts a class in the routine; 409 timetable_clash names any
	// section / teacher / room already busy in that slot.
	CreateEntry(ctx context.Context, in EntryInput) (Entry, error)
	// UpdateEntry moves or changes a class (same checks, itself excluded).
	UpdateEntry(ctx context.Context, id uuid.UUID, in EntryInput) (Entry, error)
	DeleteEntry(ctx context.Context, id uuid.UUID) error
	// View returns one routine: a section's, a teacher's or a room's.
	View(ctx context.Context, f ViewFilter) (View, error)
	// PDF renders a routine; returns the filename and the file.
	PDF(ctx context.Context, f ViewFilter) (string, io.Reader, error)
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	staff     Staff
	pdf       PDFRenderer
	schools   SchoolsFunc
}

// Deps groups the service's collaborators.
type Deps struct {
	Pool      *pgxpool.Pool
	Academics Academics
	Staff     Staff
	PDF       PDFRenderer // nil: PDF export answers 503 pdf_unavailable
	Schools   SchoolsFunc // nil: no school name on the PDF
}

// NewService builds the timetable service.
func NewService(d Deps) Service {
	return &service{
		repo:      &repository{pool: d.Pool, q: timetabledb.New(d.Pool)},
		academics: d.Academics, staff: d.Staff, pdf: d.PDF, schools: d.Schools,
	}
}

// ---------------------------------------------------------------- periods

func toPeriod(r timetabledb.Period) Period {
	return Period{ID: r.ID, Name: r.Name, StartMinute: int(r.StartMinute), EndMinute: int(r.EndMinute),
		IsBreak: r.IsBreak, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

func validatePeriod(in *PeriodInput) error {
	in.Name = strings.TrimSpace(in.Name)
	d := map[string]any{}
	if in.Name == "" || len(in.Name) > 50 {
		d["name"] = "is required (at most 50 characters)"
	}
	if in.StartMinute < 0 || in.StartMinute > 1439 {
		d["start_time"] = "must be a time like 08:00"
	}
	if in.EndMinute <= in.StartMinute || in.EndMinute > 1440 {
		d["end_time"] = "must be after start_time"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

func (s *service) ListPeriods(ctx context.Context) ([]Period, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListPeriods(ctx, sid)
	if err != nil {
		return nil, wrap("list periods", err)
	}
	out := make([]Period, len(rows))
	for i, r := range rows {
		out[i] = toPeriod(r)
	}
	return out, nil
}

func (s *service) CreatePeriod(ctx context.Context, in PeriodInput) (Period, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Period{}, err
	}
	if err := validatePeriod(&in); err != nil {
		return Period{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Period{}, err
	}
	r, err := s.repo.q.CreatePeriod(ctx, timetabledb.CreatePeriodParams{
		ID: id, SchoolID: sid, Name: in.Name, StartMinute: int16(in.StartMinute), EndMinute: int16(in.EndMinute), IsBreak: in.IsBreak, //nolint:gosec // G115: validated 0..1440
	})
	if isUniqueViolation(err) {
		return Period{}, errDuplicate("name")
	}
	if err != nil {
		return Period{}, wrap("create period", err)
	}
	return toPeriod(r), nil
}

func (s *service) UpdatePeriod(ctx context.Context, id uuid.UUID, in PeriodInput) (Period, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Period{}, err
	}
	if err := validatePeriod(&in); err != nil {
		return Period{}, err
	}
	if in.IsBreak {
		// A period with classes can't become a break.
		n, err := s.repo.q.CountPeriodEntries(ctx, timetabledb.CountPeriodEntriesParams{SchoolID: sid, PeriodID: id})
		if err != nil {
			return Period{}, wrap("count period entries", err)
		}
		if n > 0 {
			return Period{}, ErrPeriodInUse
		}
	}
	r, err := s.repo.q.UpdatePeriod(ctx, timetabledb.UpdatePeriodParams{
		ID: id, SchoolID: sid, Name: in.Name, StartMinute: int16(in.StartMinute), EndMinute: int16(in.EndMinute), IsBreak: in.IsBreak, //nolint:gosec // G115: validated 0..1440
	})
	switch {
	case isNotFound(err):
		return Period{}, ErrPeriodNotFound
	case isUniqueViolation(err):
		return Period{}, errDuplicate("name")
	case err != nil:
		return Period{}, wrap("update period", err)
	}
	return toPeriod(r), nil
}

func (s *service) DeletePeriod(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	n, err := s.repo.q.CountPeriodEntries(ctx, timetabledb.CountPeriodEntriesParams{SchoolID: sid, PeriodID: id})
	if err != nil {
		return wrap("count period entries", err)
	}
	if n > 0 {
		return ErrPeriodInUse
	}
	rows, err := s.repo.q.SoftDeletePeriod(ctx, timetabledb.SoftDeletePeriodParams{ID: id, SchoolID: sid})
	if err != nil {
		return wrap("delete period", err)
	}
	if rows == 0 {
		return ErrPeriodNotFound
	}
	return nil
}

// ---------------------------------------------------------------- rooms

func toRoom(r timetabledb.Room) Room {
	var c *int
	if r.Capacity != nil {
		v := int(*r.Capacity)
		c = &v
	}
	return Room{ID: r.ID, Name: r.Name, Capacity: c, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}

func validateRoom(in *RoomInput) (*int32, error) {
	in.Name = strings.TrimSpace(in.Name)
	d := map[string]any{}
	if in.Name == "" || len(in.Name) > 50 {
		d["name"] = "is required (at most 50 characters)"
	}
	var c *int32
	if in.Capacity != nil {
		if *in.Capacity < 1 || *in.Capacity > 1000 {
			d["capacity"] = "must be between 1 and 1000"
		} else {
			v := int32(*in.Capacity) //nolint:gosec // G115: checked 1..1000
			c = &v
		}
	}
	if len(d) > 0 {
		return nil, errInvalid(d)
	}
	return c, nil
}

func (s *service) ListRooms(ctx context.Context) ([]Room, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListRooms(ctx, sid)
	if err != nil {
		return nil, wrap("list rooms", err)
	}
	out := make([]Room, len(rows))
	for i, r := range rows {
		out[i] = toRoom(r)
	}
	return out, nil
}

func (s *service) CreateRoom(ctx context.Context, in RoomInput) (Room, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Room{}, err
	}
	capacity, err := validateRoom(&in)
	if err != nil {
		return Room{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Room{}, err
	}
	r, err := s.repo.q.CreateRoom(ctx, timetabledb.CreateRoomParams{ID: id, SchoolID: sid, Name: in.Name, Capacity: capacity})
	if isUniqueViolation(err) {
		return Room{}, errDuplicate("name")
	}
	if err != nil {
		return Room{}, wrap("create room", err)
	}
	return toRoom(r), nil
}

func (s *service) UpdateRoom(ctx context.Context, id uuid.UUID, in RoomInput) (Room, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Room{}, err
	}
	capacity, err := validateRoom(&in)
	if err != nil {
		return Room{}, err
	}
	r, err := s.repo.q.UpdateRoom(ctx, timetabledb.UpdateRoomParams{ID: id, SchoolID: sid, Name: in.Name, Capacity: capacity})
	switch {
	case isNotFound(err):
		return Room{}, ErrRoomNotFound
	case isUniqueViolation(err):
		return Room{}, errDuplicate("name")
	case err != nil:
		return Room{}, wrap("update room", err)
	}
	return toRoom(r), nil
}

func (s *service) DeleteRoom(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	n, err := s.repo.q.CountRoomEntries(ctx, timetabledb.CountRoomEntriesParams{SchoolID: sid, RoomID: &id})
	if err != nil {
		return wrap("count room entries", err)
	}
	if n > 0 {
		return ErrRoomInUse
	}
	rows, err := s.repo.q.SoftDeleteRoom(ctx, timetabledb.SoftDeleteRoomParams{ID: id, SchoolID: sid})
	if err != nil {
		return wrap("delete room", err)
	}
	if rows == 0 {
		return ErrRoomNotFound
	}
	return nil
}

// ---------------------------------------------------------------- names

// names resolves ids to what a routine shows. It is loaded once per request
// (a school has tens of classes and subjects, not thousands).
type names struct {
	periods  map[uuid.UUID]Period
	rooms    map[uuid.UUID]Room
	sections map[uuid.UUID]academics.Section
	classes  map[uuid.UUID]academics.Class
	subjects map[uuid.UUID]academics.Subject
	staff    map[uuid.UUID]string
}

func (s *service) loadNames(ctx context.Context) (*names, error) {
	n := &names{
		periods: map[uuid.UUID]Period{}, rooms: map[uuid.UUID]Room{}, sections: map[uuid.UUID]academics.Section{},
		classes: map[uuid.UUID]academics.Class{}, subjects: map[uuid.UUID]academics.Subject{}, staff: map[uuid.UUID]string{},
	}
	periods, err := s.ListPeriods(ctx)
	if err != nil {
		return nil, err
	}
	for _, p := range periods {
		n.periods[p.ID] = p
	}
	rooms, err := s.ListRooms(ctx)
	if err != nil {
		return nil, err
	}
	for _, r := range rooms {
		n.rooms[r.ID] = r
	}
	all := httpx.Page{Page: 1, PageSize: httpx.MaxPageSize}
	classes, _, err := s.academics.ListClasses(ctx, all)
	if err != nil {
		return nil, err
	}
	for _, c := range classes {
		n.classes[c.ID] = c
		for _, sec := range c.Sections {
			n.sections[sec.ID] = sec
		}
	}
	// Subjects and staff can pass one page: read until a short page.
	for p := 1; ; p++ {
		subs, _, err := s.academics.ListSubjects(ctx, "", httpx.Page{Page: p, PageSize: httpx.MaxPageSize})
		if err != nil {
			return nil, err
		}
		for _, sub := range subs {
			n.subjects[sub.ID] = sub
		}
		if len(subs) < httpx.MaxPageSize {
			break
		}
	}
	for p := 1; ; p++ {
		people, _, err := s.staff.ListStaff(ctx, staff.StaffFilter{}, httpx.Page{Page: p, PageSize: httpx.MaxPageSize})
		if err != nil {
			return nil, err
		}
		for _, st := range people {
			n.staff[st.ID] = st.FullName
		}
		if len(people) < httpx.MaxPageSize {
			break
		}
	}
	return n, nil
}

func (n *names) entry(r timetabledb.TimetableEntry) Entry {
	p := n.periods[r.PeriodID]
	sec := n.sections[r.SectionID]
	sub := n.subjects[r.SubjectID]
	e := Entry{
		ID: r.ID, AcademicYearID: r.AcademicYearID, Day: r.Day,
		PeriodID: r.PeriodID, PeriodName: p.Name, StartMinute: p.StartMinute, EndMinute: p.EndMinute,
		ClassID: sec.ClassID, ClassName: n.classes[sec.ClassID].Name, SectionID: r.SectionID, SectionName: sec.Name,
		SubjectID: r.SubjectID, SubjectCode: sub.Code, SubjectName: sub.Name,
		StaffID: r.StaffID, StaffName: n.staff[r.StaffID], RoomID: r.RoomID,
	}
	if r.RoomID != nil {
		e.RoomName = n.rooms[*r.RoomID].Name
	}
	return e
}

// ---------------------------------------------------------------- entries

func (s *service) yearID(ctx context.Context, id *uuid.UUID) (uuid.UUID, error) {
	if id != nil {
		y, err := s.academics.GetAcademicYear(ctx, *id)
		if err != nil {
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

// validateEntry checks every field and gathers all problems at once.
func (s *service) validateEntry(ctx context.Context, in EntryInput, n *names) error {
	d := map[string]any{}
	if !slices.Contains(Days, in.Day) {
		d["day"] = "must be one of: " + strings.Join(Days, " ")
	}
	if p, ok := n.periods[in.PeriodID]; !ok {
		d["period_id"] = "period not found"
	} else if p.IsBreak {
		d["period_id"] = "is a break; classes can't be put in it"
	}
	sec, ok := n.sections[in.SectionID]
	if !ok {
		d["section_id"] = "section not found"
	} else {
		subs, err := s.academics.ListClassSubjects(ctx, sec.ClassID)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(subs, func(cs academics.ClassSubject) bool { return cs.Subject.ID == in.SubjectID }) {
			d["subject_id"] = "is not a subject of this class"
		}
	}
	if st, err := s.staff.GetStaff(ctx, in.StaffID); err != nil {
		d["staff_id"] = "staff member not found"
	} else if st.Status != staff.StatusActive || (st.StaffType != staff.TypeTeacher && st.StaffType != staff.TypeAdmin) {
		d["staff_id"] = "must be an active teacher"
	}
	if in.RoomID != nil {
		if _, ok := n.rooms[*in.RoomID]; !ok {
			d["room_id"] = "room not found"
		}
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

// clashes lists what already occupies the slot for this section, teacher
// or room (one entry can clash in several ways).
func (s *service) clashes(ctx context.Context, sid, yearID uuid.UUID, in EntryInput, exclude *uuid.UUID, n *names) ([]Conflict, error) {
	rows, err := s.repo.q.FindClashes(ctx, timetabledb.FindClashesParams{
		SchoolID: sid, AcademicYearID: yearID, Day: in.Day, PeriodID: in.PeriodID, ExcludeID: exclude,
		SectionID: in.SectionID, StaffID: in.StaffID, RoomID: in.RoomID,
	})
	if err != nil {
		return nil, wrap("find clashes", err)
	}
	var out []Conflict
	for _, r := range rows {
		e := n.entry(r)
		if r.StaffID == in.StaffID {
			out = append(out, Conflict{Kind: "teacher", Entry: e})
		}
		if r.RoomID != nil && in.RoomID != nil && *r.RoomID == *in.RoomID {
			out = append(out, Conflict{Kind: "room", Entry: e})
		}
		if r.SectionID == in.SectionID {
			out = append(out, Conflict{Kind: "section", Entry: e})
		}
	}
	return out, nil
}

// clashError is 409 timetable_clash: the message reads as sentences and the
// details carry each conflict (kind + the entry) for the UI to show on cells.
func clashError(cs []Conflict) error {
	msgs := make([]string, len(cs))
	list := make([]map[string]any, len(cs))
	for i, c := range cs {
		msgs[i] = c.Message()
		list[i] = map[string]any{"kind": c.Kind, "message": c.Message(), "entry": ToEntryResponse(c.Entry)}
	}
	return httpx.NewError(409, "timetable_clash", strings.Join(msgs, "; ")).WithDetails(map[string]any{"conflicts": list})
}

// raced turns a unique-index violation (someone saved the same slot a moment
// ago) into the same clear error as the check before the write.
func (s *service) raced(ctx context.Context, sid, yearID uuid.UUID, in EntryInput, exclude *uuid.UUID, n *names) error {
	cs, err := s.clashes(ctx, sid, yearID, in, exclude, n)
	if err != nil {
		return err
	}
	if len(cs) == 0 {
		return httpx.NewError(409, "timetable_clash", "this slot was just taken; reload and try again")
	}
	return clashError(cs)
}

func (s *service) CreateEntry(ctx context.Context, in EntryInput) (Entry, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Entry{}, err
	}
	yearID, err := s.yearID(ctx, in.AcademicYearID)
	if err != nil {
		return Entry{}, err
	}
	n, err := s.loadNames(ctx)
	if err != nil {
		return Entry{}, err
	}
	if err := s.validateEntry(ctx, in, n); err != nil {
		return Entry{}, err
	}
	if cs, err := s.clashes(ctx, sid, yearID, in, nil, n); err != nil {
		return Entry{}, err
	} else if len(cs) > 0 {
		return Entry{}, clashError(cs)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Entry{}, err
	}
	r, err := s.repo.q.CreateEntry(ctx, timetabledb.CreateEntryParams{
		ID: id, SchoolID: sid, AcademicYearID: yearID, Day: in.Day, PeriodID: in.PeriodID,
		SectionID: in.SectionID, SubjectID: in.SubjectID, StaffID: in.StaffID, RoomID: in.RoomID,
	})
	if isUniqueViolation(err) {
		return Entry{}, s.raced(ctx, sid, yearID, in, nil, n)
	}
	if err != nil {
		return Entry{}, wrap("create entry", err)
	}
	return n.entry(r), nil
}

func (s *service) UpdateEntry(ctx context.Context, id uuid.UUID, in EntryInput) (Entry, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Entry{}, err
	}
	cur, err := s.repo.q.GetEntry(ctx, timetabledb.GetEntryParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Entry{}, ErrEntryNotFound
	}
	if err != nil {
		return Entry{}, wrap("get entry", err)
	}
	n, err := s.loadNames(ctx)
	if err != nil {
		return Entry{}, err
	}
	if err := s.validateEntry(ctx, in, n); err != nil {
		return Entry{}, err
	}
	if cs, err := s.clashes(ctx, sid, cur.AcademicYearID, in, &id, n); err != nil {
		return Entry{}, err
	} else if len(cs) > 0 {
		return Entry{}, clashError(cs)
	}
	r, err := s.repo.q.UpdateEntry(ctx, timetabledb.UpdateEntryParams{
		ID: id, SchoolID: sid, Day: in.Day, PeriodID: in.PeriodID,
		SectionID: in.SectionID, SubjectID: in.SubjectID, StaffID: in.StaffID, RoomID: in.RoomID,
	})
	if isUniqueViolation(err) {
		return Entry{}, s.raced(ctx, sid, cur.AcademicYearID, in, &id, n)
	}
	if err != nil {
		return Entry{}, wrap("update entry", err)
	}
	return n.entry(r), nil
}

func (s *service) DeleteEntry(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	rows, err := s.repo.q.DeleteEntry(ctx, timetabledb.DeleteEntryParams{ID: id, SchoolID: sid})
	if err != nil {
		return wrap("delete entry", err)
	}
	if rows == 0 {
		return ErrEntryNotFound
	}
	return nil
}

// ---------------------------------------------------------------- views

func (s *service) View(ctx context.Context, f ViewFilter) (View, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return View{}, err
	}
	set := 0
	for _, p := range []*uuid.UUID{f.SectionID, f.StaffID, f.RoomID} {
		if p != nil {
			set++
		}
	}
	if set != 1 {
		return View{}, errInvalid(map[string]any{"section_id": "give exactly one of section_id, staff_id or room_id"})
	}
	yearID, err := s.yearID(ctx, f.AcademicYearID)
	if err != nil {
		return View{}, err
	}
	n, err := s.loadNames(ctx)
	if err != nil {
		return View{}, err
	}
	v := View{AcademicYearID: yearID, Days: Days[:6]}
	switch {
	case f.SectionID != nil:
		sec, ok := n.sections[*f.SectionID]
		if !ok {
			return View{}, httpx.NewError(404, "section_not_found", "section not found")
		}
		v.Kind, v.ID, v.Name = "section", sec.ID, n.classes[sec.ClassID].Name+" · "+sec.Name
	case f.StaffID != nil:
		name, ok := n.staff[*f.StaffID]
		if !ok {
			return View{}, httpx.NewError(404, "staff_not_found", "staff member not found")
		}
		v.Kind, v.ID, v.Name = "teacher", *f.StaffID, name
	default:
		room, ok := n.rooms[*f.RoomID]
		if !ok {
			return View{}, ErrRoomNotFound
		}
		v.Kind, v.ID, v.Name = "room", room.ID, room.Name
	}
	rows, err := s.repo.q.ListEntries(ctx, timetabledb.ListEntriesParams{
		SchoolID: sid, AcademicYearID: yearID, SectionID: f.SectionID, StaffID: f.StaffID, RoomID: f.RoomID,
	})
	if err != nil {
		return View{}, wrap("list entries", err)
	}
	v.Entries = make([]Entry, len(rows))
	for i, r := range rows {
		v.Entries[i] = n.entry(r)
		if r.Day == "fri" {
			v.Days = Days // a school with Friday classes gets a Friday row
		}
	}
	// Day order (Saturday first), then the period's time.
	slices.SortFunc(v.Entries, func(a, b Entry) int {
		if d := slices.Index(Days, a.Day) - slices.Index(Days, b.Day); d != 0 {
			return d
		}
		return a.StartMinute - b.StartMinute
	})
	for _, p := range n.periods {
		v.Periods = append(v.Periods, p)
	}
	slices.SortFunc(v.Periods, func(a, b Period) int { return a.StartMinute - b.StartMinute })
	return v, nil
}
