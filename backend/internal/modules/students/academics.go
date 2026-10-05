package students

import (
	"context"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is the part of the academics module this module needs.
// Declaring a small interface here (on the consumer side) is idiomatic Go:
// we depend only on the methods we call, and tests can pass a fake.
// *academics.service satisfies it automatically — no "implements" keyword.
type Academics interface {
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
}

// catalog caches class/section names for one request so list endpoints can
// show "Class 6 / A" without querying academics once per row.
type catalog struct {
	classes  map[uuid.UUID]academics.Class
	sections map[uuid.UUID]academics.Section
}

func (s *service) loadCatalog(ctx context.Context) (catalog, error) {
	list, _, err := s.academics.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return catalog{}, err
	}
	c := catalog{classes: map[uuid.UUID]academics.Class{}, sections: map[uuid.UUID]academics.Section{}}
	for _, cl := range list {
		c.classes[cl.ID] = cl
		for _, sec := range cl.Sections {
			c.sections[sec.ID] = sec
		}
	}
	return c, nil
}

func (c catalog) name(e *Enrollment) {
	if cl, ok := c.classes[e.ClassID]; ok {
		e.ClassName = cl.Name
	}
	if sec, ok := c.sections[e.SectionID]; ok {
		e.SectionName = sec.Name
	}
}

// resolvedPlacement is a placement whose year/class/section were verified to
// exist in the caller's school and to fit together.
type resolvedPlacement struct {
	Year    academics.AcademicYear
	Class   academics.Class
	Section academics.Section
	Roll    int
}

// resolvePlacement checks year, class and section belong to this school and
// that the section is part of the class. field prefixes error details.
func (s *service) resolvePlacement(ctx context.Context, p Placement, field string) (resolvedPlacement, error) {
	var (
		year academics.AcademicYear
		err  error
	)
	if p.AcademicYearID == nil {
		year, err = s.academics.GetActiveAcademicYear(ctx)
	} else {
		year, err = s.academics.GetAcademicYear(ctx, *p.AcademicYearID)
	}
	if err != nil {
		if ae := httpx.AsAppError(err); ae.Status == 404 {
			return resolvedPlacement{}, errInvalid(map[string]any{field + "academic_year_id": ae.Message})
		}
		return resolvedPlacement{}, err
	}

	class, err := s.academics.GetClass(ctx, p.ClassID)
	if err != nil {
		if httpx.AsAppError(err).Status == 404 {
			return resolvedPlacement{}, errInvalid(map[string]any{field + "class_id": "class not found"})
		}
		return resolvedPlacement{}, err
	}
	for _, sec := range class.Sections {
		if sec.ID == p.SectionID {
			return resolvedPlacement{Year: year, Class: class, Section: sec, Roll: p.Roll}, nil
		}
	}
	return resolvedPlacement{}, errInvalid(map[string]any{field + "section_id": "section does not belong to the class"})
}
