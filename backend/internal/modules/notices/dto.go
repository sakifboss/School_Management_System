package notices

import (
	"time"

	"github.com/google/uuid"
)

// noticeRequest creates or replaces a notice. Times are RFC 3339
// (e.g. "2026-03-20T09:00:00+06:00").
type noticeRequest struct {
	Title         string     `json:"title" validate:"required,max=200"`
	Body          string     `json:"body" validate:"max=10000"`
	AudienceRoles []string   `json:"audience_roles" validate:"max=6"`
	ClassID       *string    `json:"class_id" validate:"omitempty,uuid"`
	SectionID     *string    `json:"section_id" validate:"omitempty,uuid"`
	PublishAt     *time.Time `json:"publish_at"`
	ExpiresAt     *time.Time `json:"expires_at"`
	Pinned        bool       `json:"is_pinned"`
}

func (r noticeRequest) input() NoticeInput {
	return NoticeInput{
		Title: r.Title, Body: r.Body, AudienceRoles: r.AudienceRoles, ClassID: parseOpt(r.ClassID), SectionID: parseOpt(r.SectionID),
		PublishAt: r.PublishAt, ExpiresAt: r.ExpiresAt, Pinned: r.Pinned,
	}
}

// parseOpt parses an optional UUID already checked by the validator.
func parseOpt(s *string) *uuid.UUID {
	if s == nil || *s == "" {
		return nil
	}
	id := uuid.MustParse(*s)
	return &id
}

type attachmentResponse struct {
	ID          uuid.UUID `json:"id"`
	FileName    string    `json:"file_name"`
	ContentType string    `json:"content_type"`
	SizeBytes   int64     `json:"size_bytes"`
	CreatedAt   time.Time `json:"created_at"`
}

func toAttachmentResponse(a Attachment) attachmentResponse {
	return attachmentResponse{ID: a.ID, FileName: a.FileName, ContentType: a.ContentType, SizeBytes: a.SizeBytes, CreatedAt: a.CreatedAt}
}

// NoticeResponse is the JSON form of a notice (exported for the dashboard).
type NoticeResponse struct {
	ID            uuid.UUID            `json:"id"`
	Title         string               `json:"title"`
	Body          string               `json:"body"`
	AudienceRoles []string             `json:"audience_roles"`
	ClassID       *uuid.UUID           `json:"class_id"`
	ClassName     string               `json:"class_name"`
	SectionID     *uuid.UUID           `json:"section_id"`
	SectionName   string               `json:"section_name"`
	PublishAt     time.Time            `json:"publish_at"`
	ExpiresAt     *time.Time           `json:"expires_at"`
	Pinned        bool                 `json:"is_pinned"`
	State         string               `json:"state"`
	CreatedBy     *uuid.UUID           `json:"created_by"`
	Attachments   []attachmentResponse `json:"attachments"`
	CreatedAt     time.Time            `json:"created_at"`
	UpdatedAt     time.Time            `json:"updated_at"`
}

// ToResponse maps a notice to its JSON form.
func ToResponse(n Notice) NoticeResponse {
	out := NoticeResponse{
		ID: n.ID, Title: n.Title, Body: n.Body, AudienceRoles: n.AudienceRoles, ClassID: n.ClassID, ClassName: n.ClassName,
		SectionID: n.SectionID, SectionName: n.SectionName, PublishAt: n.PublishAt, ExpiresAt: n.ExpiresAt, Pinned: n.Pinned,
		State: n.State, CreatedBy: n.CreatedBy, Attachments: make([]attachmentResponse, len(n.Attachments)),
		CreatedAt: n.CreatedAt, UpdatedAt: n.UpdatedAt,
	}
	for i, a := range n.Attachments {
		out.Attachments[i] = toAttachmentResponse(a)
	}
	return out
}
