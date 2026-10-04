package httpx

import (
	"net/http"
	"strconv"
)

const (
	DefaultPageSize = 20
	MaxPageSize     = 100
)

// Page is the parsed ?page=&page_size= query. Page is 1-based.
type Page struct {
	Page     int
	PageSize int
}

// Offset is the SQL OFFSET for this page.
func (p Page) Offset() int32 { return int32((p.Page - 1) * p.PageSize) }

// Limit is the SQL LIMIT for this page.
func (p Page) Limit() int32 { return int32(p.PageSize) }

// ParsePage reads page and page_size from the query string, falling back to
// defaults for missing or invalid values and capping page_size.
func ParsePage(r *http.Request) Page {
	q := r.URL.Query()
	page, err := strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 {
		page = 1
	}
	size, err := strconv.Atoi(q.Get("page_size"))
	if err != nil || size < 1 {
		size = DefaultPageSize
	}
	if size > MaxPageSize {
		size = MaxPageSize
	}
	return Page{Page: page, PageSize: size}
}

// PageMeta is the "meta" object of a paginated list response.
type PageMeta struct {
	Page       int   `json:"page"`
	PageSize   int   `json:"page_size"`
	Total      int64 `json:"total"`
	TotalPages int   `json:"total_pages"`
}

// ListResponse is the standard paginated response: {"data": [...], "meta": {...}}.
// It is generic so each module keeps typed DTOs ([T any] = any element type).
type ListResponse[T any] struct {
	Data []T      `json:"data"`
	Meta PageMeta `json:"meta"`
}

// NewList builds a ListResponse. A nil slice is turned into [] so the JSON
// is always an array, never null.
func NewList[T any](items []T, p Page, total int64) ListResponse[T] {
	if items == nil {
		items = []T{}
	}
	pages := 0
	if p.PageSize > 0 {
		pages = int((total + int64(p.PageSize) - 1) / int64(p.PageSize))
	}
	return ListResponse[T]{
		Data: items,
		Meta: PageMeta{Page: p.Page, PageSize: p.PageSize, Total: total, TotalPages: pages},
	}
}
