// Package money formats amounts stored as integer poisha (1 BDT = 100
// poisha). Money is never a float anywhere in the system (CLAUDE.md rule 6);
// this package only turns integers into text for receipts and reports.
package money

import (
	"strconv"
	"strings"
)

// FormatTaka formats poisha as taka with Bangladeshi (lakh/crore) digit
// grouping and two decimals: 123456750 -> "12,34,567.50".
func FormatTaka(poisha int64) string {
	neg := poisha < 0
	if neg {
		poisha = -poisha
	}
	whole, frac := poisha/100, poisha%100
	s := groupLakh(strconv.FormatInt(whole, 10)) + "." + pad2(frac)
	if neg {
		return "-" + s
	}
	return s
}

// FormatTakaSymbol adds the taka sign: "৳12,34,567.50".
func FormatTakaSymbol(poisha int64) string {
	s := FormatTaka(poisha)
	if strings.HasPrefix(s, "-") {
		return "-৳" + s[1:]
	}
	return "৳" + s
}

// groupLakh puts a comma after the last three digits, then after every two:
// 1234567 -> 12,34,567.
func groupLakh(d string) string {
	if len(d) <= 3 {
		return d
	}
	head, tail := d[:len(d)-3], d[len(d)-3:]
	var parts []string
	for len(head) > 2 {
		parts = append([]string{head[len(head)-2:]}, parts...)
		head = head[:len(head)-2]
	}
	if head != "" {
		parts = append([]string{head}, parts...)
	}
	return strings.Join(parts, ",") + "," + tail
}

func pad2(n int64) string {
	if n < 10 {
		return "0" + strconv.FormatInt(n, 10)
	}
	return strconv.FormatInt(n, 10)
}
