package exercise

import (
	"github.com/gofrs/uuid"
)

// The wide recipients of a module, as the list names and filters them.
const (
	OpenToEvents = "events"
	OpenToNobody = "none"
)

type CreateExerciseInput struct {
	Name        string
	Description string
	Tags        []string
	CreatedBy   uuid.UUID
	// OwnerEventID: nil creates a catalog exercise, else one owned by that
	// event.
	OwnerEventID *uuid.UUID
}

type UpdateExerciseInput struct {
	ID          uuid.UUID
	Name        string
	Description string
	Tags        []string
	UpdatedBy   uuid.UUID
	// Revision is the revision of the working copy the editor started from (opaque, "" when it saw none).
	Revision string
}

type ExercisesFilter struct {
	Search string
	// Tags: any of them; TagsAll: every one of them; TagsNone: none of them (the last two: page lists only).
	Tags     []string
	TagsAll  []string
	TagsNone []string
	Status   string
	// Statuses: any of them, Status included (page lists only); archived among them lists archived tasks too.
	Statuses []string
	// AuthorIDs: authored by any of them (page lists only).
	AuthorIDs []uuid.UUID
	// DifficultyMin/Max: the rounded average difficulty level 1..5, inclusive; 0 = no bound (page lists only).
	DifficultyMin int
	DifficultyMax int
	// Difficulties: the rounded average level is any of them, 1..5 (page lists only).
	Difficulties []int
	Archived     string // "only"; anything else = "exclude"
	Cursor       uuid.UUID
	Page         int
	PageSize     int
	SortBy       string
	SortDir      string
	// W4 visibility filters: Scope '' | catalog | event; EventIDs keeps what
	// is relevant to ANY of the events; Infrastructure '' | yes | no.
	Scope          string
	EventIDs       []uuid.UUID
	Infrastructure string
	// Fits: any of competition or not_for_events (by the published version, by the draft while never published); other values do not filter.
	Fits []string
	// OpenTo: wide recipients, any of them (OpenToEvents, OpenToNobody); empty does not filter. Offset pages only.
	OpenTo []string
}
