package pagination

import (
	"encoding/base64"
	"encoding/json"

	"github.com/gofrs/uuid"
)

// SortCursor is the cursor of a list sorted by a chosen column: the sort it belongs to and the key and id of the last
// row of the page. The next page starts after that pair, so rows with equal keys are neither repeated nor skipped.
type SortCursor struct {
	By   string    `json:"b"`
	Desc bool      `json:"d"`
	Key  string    `json:"k"`
	ID   uuid.UUID `json:"i"`
}

// Encode returns the opaque form of the cursor.
func (c SortCursor) Encode() string {
	raw, _ := json.Marshal(c) // strings, a bool and a uuid always marshal
	return base64.RawURLEncoding.EncodeToString(raw)
}

// DecodeSortCursor reads a cursor of the list sorted by `by`. A cursor of another sort, or anything else, is
// ErrInvalidCursor: it must never silently restart the list. An empty string is the first page (nil).
func DecodeSortCursor(raw, by string, desc bool) (*SortCursor, error) {
	if raw == "" {
		return nil, nil
	}
	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return nil, ErrInvalidCursor
	}
	var c SortCursor
	if err = json.Unmarshal(
		data,
		&c,
	); err != nil || c.By != by || c.Desc != desc ||
		c.ID == uuid.Nil {
		return nil, ErrInvalidCursor
	}
	return &c, nil
}

// SortedPage is the response of a sorted cursor list; NextCursor is absent on the last page.
type SortedPage[T any] struct {
	Total      int64  `json:"Total"`
	Items      []T    `json:"Items"`
	NextCursor string `json:"NextCursor,omitempty"`
}

// NewSortedPage assembles the response; a nil items slice is an empty list.
func NewSortedPage[T any](items []T, next string, total int64) SortedPage[T] {
	if items == nil {
		items = []T{}
	}
	return SortedPage[T]{Total: total, Items: items, NextCursor: next}
}
