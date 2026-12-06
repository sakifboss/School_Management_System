// Package emergency is the emergency contacts list every panel shows: the
// country-wide numbers (built in) and each school's own numbers, which the
// office manages.
package emergency

import (
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Permission strings used by this module (migration 000017).
const (
	PermRead  = "emergency:read"
	PermWrite = "emergency:write"
)

// Categories a contact can have (the apps pick an icon from it).
var Categories = []string{"emergency", "school", "police", "fire", "hospital", "ambulance", "helpline", "other"}

// Limits.
const (
	MaxContacts = 50 // per school
	MaxName     = 100
	MaxNotes    = 300
)

// Contact is one of the school's own numbers.
type Contact struct {
	ID        uuid.UUID
	Name      string
	NameBn    string
	Phone     string
	Category  string
	Notes     string
	SortOrder int
	CreatedAt time.Time
	UpdatedAt time.Time
}

// NationalContact is a country-wide number, the same for every school.
type NationalContact struct {
	Name     string
	NameBn   string
	Phone    string
	Category string
	Notes    string
}

// National is the built-in list of Bangladesh's country-wide numbers. Only
// numbers that are well established and toll-free are here; anything local
// (thana, hospital, fire station) is the school's to add, so it can be
// checked by someone who knows the area.
var National = []NationalContact{
	{Name: "National Emergency Service (police, fire, ambulance)", NameBn: "জাতীয় জরুরি সেবা (পুলিশ, ফায়ার সার্ভিস, অ্যাম্বুলেন্স)",
		Phone: "999", Category: "emergency", Notes: "Free, 24 hours"},
	{Name: "Child Helpline", NameBn: "চাইল্ড হেল্পলাইন", Phone: "1098", Category: "helpline", Notes: "Free, 24 hours"},
	{Name: "Helpline for violence against women and children", NameBn: "নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন",
		Phone: "109", Category: "helpline", Notes: "Free, 24 hours"},
}

// Input creates or replaces a contact.
type Input struct {
	Name     string
	NameBn   string
	Phone    string
	Category string
	Notes    string
}

// phoneRe: digits with optional spaces or dashes inside and an optional
// leading +, e.g. "999", "02-9555555", "+880 1711-000000".
var phoneRe = regexp.MustCompile(`^\+?[0-9][0-9 \-]*[0-9]$`)

// normalize trims the input and returns field errors (empty = valid). It is
// a pure function so the rules are easy to unit test.
func normalize(in *Input) map[string]any {
	d := map[string]any{}
	in.Name = strings.TrimSpace(in.Name)
	in.NameBn = strings.TrimSpace(in.NameBn)
	in.Phone = strings.Join(strings.Fields(in.Phone), " ") // collapse runs of spaces
	in.Category = strings.TrimSpace(in.Category)
	in.Notes = strings.TrimSpace(in.Notes)
	if in.Category == "" {
		in.Category = "other"
	}

	if in.Name == "" || utf8.RuneCountInString(in.Name) > MaxName {
		d["name"] = "is required (at most 100 characters)"
	}
	if utf8.RuneCountInString(in.NameBn) > MaxName {
		d["name_bn"] = "must be at most 100 characters"
	}
	digits := 0
	for _, r := range in.Phone {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	if !phoneRe.MatchString(in.Phone) || digits < 3 || digits > 15 {
		d["phone"] = "must be a phone number: 3 to 15 digits, spaces or dashes allowed, optional leading +"
	}
	if !slices.Contains(Categories, in.Category) {
		d["category"] = "must be one of: " + strings.Join(Categories, " ")
	}
	if utf8.RuneCountInString(in.Notes) > MaxNotes {
		d["notes"] = "must be at most 300 characters"
	}
	return d
}
