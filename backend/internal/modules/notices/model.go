package notices

import (
	"io"
	"time"

	"github.com/google/uuid"
)

// Permission strings used by this module.
const (
	PermRead  = "notices:read"
	PermWrite = "notices:write"
)

// Notice states, derived from publish_at / expires_at and the current time.
const (
	StateScheduled = "scheduled" // publish_at is in the future
	StateActive    = "active"    // visible now
	StateExpired   = "expired"   // expires_at has passed
)

// AudienceRoles are the roles a notice can be targeted at.
var AudienceRoles = []string{"school_admin", "teacher", "accountant", "librarian", "student", "guardian"}

// Limits for attachments.
const (
	MaxAttachments     = 5
	MaxAttachmentBytes = 5 << 20 // 5 MiB
)

// Notice is one notice-board entry. ClassID/SectionID nil = not limited to
// a class/section; AudienceRoles empty = every role.
type Notice struct {
	ID            uuid.UUID
	Title         string
	Body          string
	AudienceRoles []string
	ClassID       *uuid.UUID
	ClassName     string
	SectionID     *uuid.UUID
	SectionName   string
	PublishAt     time.Time
	ExpiresAt     *time.Time
	Pinned        bool
	State         string
	CreatedBy     *uuid.UUID
	Attachments   []Attachment
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

// Attachment is a file attached to a notice.
type Attachment struct {
	ID          uuid.UUID
	NoticeID    uuid.UUID
	FileName    string
	ContentType string
	SizeBytes   int64
	StorageKey  string
	CreatedAt   time.Time
}

// NoticeInput creates or replaces a notice. PublishAt nil = now on create,
// unchanged on update. If only SectionID is set, the class is taken from
// the section.
type NoticeInput struct {
	Title         string
	Body          string
	AudienceRoles []string
	ClassID       *uuid.UUID
	SectionID     *uuid.UUID
	PublishAt     *time.Time
	ExpiresAt     *time.Time
	Pinned        bool
}

// ListFilter selects notices. Managers (notices:write) see every notice and
// may filter by State; everyone else, or a manager with Board=true, gets
// their own notice board (published, unexpired, targeted at them).
type ListFilter struct {
	State string
	Board bool
}

// AttachmentUpload describes one file being uploaded. ContentType must be
// detected from the bytes by the caller, not trusted from the client.
type AttachmentUpload struct {
	FileName    string
	ContentType string
	Size        int64
	Body        io.Reader
}

// stateAt is a pure function: the state of a notice at time now.
func stateAt(publishAt time.Time, expiresAt *time.Time, now time.Time) string {
	switch {
	case publishAt.After(now):
		return StateScheduled
	case expiresAt != nil && !expiresAt.After(now):
		return StateExpired
	default:
		return StateActive
	}
}
