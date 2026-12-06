package emergency

import (
	"time"

	"github.com/google/uuid"
)

// contactRequest is the body of POST and PUT. Name and phone are required.
type contactRequest struct {
	Name     string `json:"name"`
	NameBn   string `json:"name_bn"`
	Phone    string `json:"phone"`
	Category string `json:"category"`
	Notes    string `json:"notes"`
}

func (r contactRequest) input() Input {
	return Input{Name: r.Name, NameBn: r.NameBn, Phone: r.Phone, Category: r.Category, Notes: r.Notes}
}

type reorderRequest struct {
	IDs []uuid.UUID `json:"ids"`
}

type nationalResponse struct {
	Name     string `json:"name"`
	NameBn   string `json:"name_bn"`
	Phone    string `json:"phone"`
	Category string `json:"category"`
	Notes    string `json:"notes"`
}

type contactResponse struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	NameBn    string    `json:"name_bn"`
	Phone     string    `json:"phone"`
	Category  string    `json:"category"`
	Notes     string    `json:"notes"`
	SortOrder int       `json:"sort_order"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toContactResponse(c Contact) contactResponse {
	return contactResponse{
		ID: c.ID, Name: c.Name, NameBn: c.NameBn, Phone: c.Phone, Category: c.Category, Notes: c.Notes,
		SortOrder: c.SortOrder, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func toContactResponses(list []Contact) []contactResponse {
	out := make([]contactResponse, len(list))
	for i, c := range list {
		out[i] = toContactResponse(c)
	}
	return out
}

type listResponse struct {
	National []nationalResponse `json:"national"`
	School   []contactResponse  `json:"school"`
}

func toListResponse(l List) listResponse {
	out := listResponse{National: make([]nationalResponse, len(l.National)), School: toContactResponses(l.School)}
	for i, n := range l.National {
		out.National[i] = nationalResponse{Name: n.Name, NameBn: n.NameBn, Phone: n.Phone, Category: n.Category, Notes: n.Notes}
	}
	return out
}
