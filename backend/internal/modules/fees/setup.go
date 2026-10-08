package fees

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees/feesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// ------------------------------------------------------------ fee heads

func (s *service) ListFeeHeads(ctx context.Context) ([]FeeHead, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListFeeHeads(ctx, sid)
	if err != nil {
		return nil, wrap("list fee heads", err)
	}
	out := make([]FeeHead, len(rows))
	for i, r := range rows {
		out[i] = toHead(r)
	}
	return out, nil
}

func (s *service) CreateFeeHead(ctx context.Context, in FeeHeadInput) (FeeHead, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return FeeHead{}, err
	}
	if strings.TrimSpace(in.Name) == "" {
		return FeeHead{}, errInvalid(map[string]any{"name": "is required"})
	}
	id, err := uuid.NewV7()
	if err != nil {
		return FeeHead{}, err
	}
	r, err := s.repo.q.CreateFeeHead(ctx, feesdb.CreateFeeHeadParams{ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), NameBn: strings.TrimSpace(in.NameBn)})
	if pgConstraint(err) == "uq_fee_heads_name" {
		return FeeHead{}, httpx.NewError(409, "duplicate", "a fee head with this name already exists").WithDetails(map[string]any{"name": "is already used"})
	}
	if err != nil {
		return FeeHead{}, wrap("create fee head", err)
	}
	return toHead(r), nil
}

func (s *service) UpdateFeeHead(ctx context.Context, id uuid.UUID, in FeeHeadInput) (FeeHead, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return FeeHead{}, err
	}
	if strings.TrimSpace(in.Name) == "" {
		return FeeHead{}, errInvalid(map[string]any{"name": "is required"})
	}
	r, err := s.repo.q.UpdateFeeHead(ctx, feesdb.UpdateFeeHeadParams{ID: id, SchoolID: sid, Name: strings.TrimSpace(in.Name), NameBn: strings.TrimSpace(in.NameBn)})
	if isNotFound(err) {
		return FeeHead{}, ErrHeadNotFound
	}
	if pgConstraint(err) == "uq_fee_heads_name" {
		return FeeHead{}, httpx.NewError(409, "duplicate", "a fee head with this name already exists").WithDetails(map[string]any{"name": "is already used"})
	}
	if err != nil {
		return FeeHead{}, wrap("update fee head", err)
	}
	return toHead(r), nil
}

func (s *service) DeleteFeeHead(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	if _, err := s.repo.q.GetFeeHead(ctx, feesdb.GetFeeHeadParams{ID: id, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return ErrHeadNotFound
		}
		return wrap("get fee head", err)
	}
	n, err := s.repo.q.CountStructuresUsingHead(ctx, feesdb.CountStructuresUsingHeadParams{FeeHeadID: id, SchoolID: sid})
	if err != nil {
		return wrap("count structures", err)
	}
	if n > 0 {
		return ErrHeadInUse
	}
	return wrap("delete fee head", s.repo.q.SoftDeleteFeeHead(ctx, feesdb.SoftDeleteFeeHeadParams{ID: id, SchoolID: sid}))
}

// ------------------------------------------------------- fee structures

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

func (s *service) ListFeeStructures(ctx context.Context, yearID, classID *uuid.UUID) ([]FeeStructure, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, err
	}
	yid, err := s.yearID(ctx, yearID)
	if err != nil {
		return nil, err
	}
	rows, err := s.repo.q.ListFeeStructures(ctx, feesdb.ListFeeStructuresParams{SchoolID: sid, AcademicYearID: yid, ClassID: classID})
	if err != nil {
		return nil, wrap("list fee structures", err)
	}
	return s.describeStructures(ctx, sid, rows)
}

func (s *service) describeStructures(ctx context.Context, sid uuid.UUID, rows []feesdb.FeeStructure) ([]FeeStructure, error) {
	heads, err := s.headNames(ctx, sid)
	if err != nil {
		return nil, err
	}
	classes := map[uuid.UUID]string{}
	out := make([]FeeStructure, len(rows))
	for i, r := range rows {
		if _, ok := classes[r.ClassID]; !ok {
			if c, err := s.academics.GetClass(ctx, r.ClassID); err == nil {
				classes[r.ClassID] = c.Name
			}
		}
		out[i] = FeeStructure{
			ID: r.ID, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID, ClassName: classes[r.ClassID],
			FeeHeadID: r.FeeHeadID, FeeHeadName: heads[r.FeeHeadID], AmountPoisha: r.AmountPoisha,
			Frequency: r.Frequency, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		}
	}
	return out, nil
}

func (s *service) headNames(ctx context.Context, sid uuid.UUID) (map[uuid.UUID]string, error) {
	heads, err := s.repo.q.ListFeeHeads(ctx, sid)
	if err != nil {
		return nil, wrap("list fee heads", err)
	}
	m := make(map[uuid.UUID]string, len(heads))
	for _, h := range heads {
		m[h.ID] = h.Name
	}
	return m, nil
}

func validateStructure(in FeeStructureInput) error {
	d := map[string]any{}
	if in.AmountPoisha <= 0 {
		d["amount_poisha"] = "must be more than 0"
	}
	if in.Frequency != Monthly && in.Frequency != Yearly {
		d["frequency"] = "must be one of: monthly yearly"
	}
	if len(d) > 0 {
		return errInvalid(d)
	}
	return nil
}

func (s *service) CreateFeeStructure(ctx context.Context, in FeeStructureInput) (FeeStructure, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return FeeStructure{}, err
	}
	if err := validateStructure(in); err != nil {
		return FeeStructure{}, err
	}
	yid, err := s.yearID(ctx, in.AcademicYearID)
	if err != nil {
		return FeeStructure{}, err
	}
	if _, err := s.academics.GetClass(ctx, in.ClassID); err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return FeeStructure{}, errInvalid(map[string]any{"class_id": "class not found"})
		}
		return FeeStructure{}, err
	}
	if _, err := s.repo.q.GetFeeHead(ctx, feesdb.GetFeeHeadParams{ID: in.FeeHeadID, SchoolID: sid}); err != nil {
		if isNotFound(err) {
			return FeeStructure{}, errInvalid(map[string]any{"fee_head_id": "fee head not found"})
		}
		return FeeStructure{}, wrap("get fee head", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return FeeStructure{}, err
	}
	var r feesdb.FeeStructure
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		r, err = q.CreateFeeStructure(ctx, feesdb.CreateFeeStructureParams{
			ID: id, SchoolID: sid, AcademicYearID: yid, ClassID: in.ClassID, FeeHeadID: in.FeeHeadID,
			AmountPoisha: in.AmountPoisha, Frequency: in.Frequency,
		})
		if pgConstraint(err) == "uq_fee_structures" {
			return httpx.NewError(409, "duplicate", "this class already has this fee head for the year").
				WithDetails(map[string]any{"fee_head_id": "is already used for this class"})
		}
		if err != nil {
			return wrap("create fee structure", err)
		}
		// Fee changes are audited (CLAUDE.md rule 7).
		return audit.Record(ctx, tx, audit.Entry{Action: "create", Entity: "fee_structure", EntityID: &r.ID,
			After: map[string]any{"class_id": r.ClassID, "fee_head_id": r.FeeHeadID, "amount_poisha": r.AmountPoisha, "frequency": r.Frequency}})
	})
	if err != nil {
		return FeeStructure{}, err
	}
	list, err := s.describeStructures(ctx, sid, []feesdb.FeeStructure{r})
	if err != nil {
		return FeeStructure{}, err
	}
	return list[0], nil
}

// UpdateFeeStructure changes amount/frequency for FUTURE invoices; invoices
// already generated keep their amounts.
func (s *service) UpdateFeeStructure(ctx context.Context, id uuid.UUID, in FeeStructureInput) (FeeStructure, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return FeeStructure{}, err
	}
	if err := validateStructure(in); err != nil {
		return FeeStructure{}, err
	}
	var r feesdb.FeeStructure
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		old, err := q.GetFeeStructure(ctx, feesdb.GetFeeStructureParams{ID: id, SchoolID: sid})
		if isNotFound(err) {
			return ErrStructureNotFound
		}
		if err != nil {
			return wrap("get fee structure", err)
		}
		r, err = q.UpdateFeeStructure(ctx, feesdb.UpdateFeeStructureParams{ID: id, SchoolID: sid, AmountPoisha: in.AmountPoisha, Frequency: in.Frequency})
		if err != nil {
			return wrap("update fee structure", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "update", Entity: "fee_structure", EntityID: &id,
			Before: map[string]any{"amount_poisha": old.AmountPoisha, "frequency": old.Frequency},
			After:  map[string]any{"amount_poisha": r.AmountPoisha, "frequency": r.Frequency}})
	})
	if err != nil {
		return FeeStructure{}, err
	}
	list, err := s.describeStructures(ctx, sid, []feesdb.FeeStructure{r})
	if err != nil {
		return FeeStructure{}, err
	}
	return list[0], nil
}

func (s *service) DeleteFeeStructure(ctx context.Context, id uuid.UUID) error {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	return s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		old, err := q.GetFeeStructure(ctx, feesdb.GetFeeStructureParams{ID: id, SchoolID: sid})
		if isNotFound(err) {
			return ErrStructureNotFound
		}
		if err != nil {
			return wrap("get fee structure", err)
		}
		if err := q.SoftDeleteFeeStructure(ctx, feesdb.SoftDeleteFeeStructureParams{ID: id, SchoolID: sid}); err != nil {
			return wrap("delete fee structure", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "delete", Entity: "fee_structure", EntityID: &id,
			Before: map[string]any{"amount_poisha": old.AmountPoisha, "frequency": old.Frequency}})
	})
}

func toHead(r feesdb.FeeHead) FeeHead {
	return FeeHead{ID: r.ID, Name: r.Name, NameBn: r.NameBn, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
}
