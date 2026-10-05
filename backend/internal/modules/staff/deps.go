package staff

import (
	"context"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module.
type Academics interface {
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	GetSection(ctx context.Context, id uuid.UUID) (academics.Section, error)
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
	ListSubjects(ctx context.Context, search string, p httpx.Page) ([]academics.Subject, int64, error)
	ListClassSubjects(ctx context.Context, classID uuid.UUID) ([]academics.ClassSubject, error)
}

// Accounts is what this module needs from the auth module: creating logins
// and checking that a user exists in the school.
type Accounts interface {
	CreateUser(ctx context.Context, in authmod.CreateUserInput) (authmod.User, error)
	LoadPrincipal(ctx context.Context, userID uuid.UUID, schoolID *uuid.UUID) (*pauth.Principal, error)
}

// catalog holds display names for one request.
type catalog struct {
	classes  map[uuid.UUID]string
	sections map[uuid.UUID]string
	subjects map[uuid.UUID]academics.Subject
}

func (s *service) loadCatalog(ctx context.Context) (catalog, error) {
	c := catalog{classes: map[uuid.UUID]string{}, sections: map[uuid.UUID]string{}, subjects: map[uuid.UUID]academics.Subject{}}
	classes, _, err := s.academics.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return c, err
	}
	for _, cl := range classes {
		c.classes[cl.ID] = cl.Name
		for _, sec := range cl.Sections {
			c.sections[sec.ID] = sec.Name
		}
	}
	// Subjects may exceed one page; walk all pages.
	for page := 1; ; page++ {
		subs, total, err := s.academics.ListSubjects(ctx, "", httpx.Page{Page: page, PageSize: httpx.MaxPageSize})
		if err != nil {
			return c, err
		}
		for _, sub := range subs {
			c.subjects[sub.ID] = sub
		}
		if int64(page*httpx.MaxPageSize) >= total {
			break
		}
	}
	return c, nil
}
