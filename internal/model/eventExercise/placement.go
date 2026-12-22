package eventExerciseModel

import (
	"time"

	"github.com/gofrs/uuid"
)

// OpenMode says how a big task of an event opens for the teams.
type OpenMode int16

const (
	// OpenWithPart: it opens together with its part (or with the event when it has none), the way it always did.
	OpenWithPart OpenMode = iota
	// OpenAtTime: it opens at OpenAt.
	OpenAtTime
	// OpenByButton: the organizer opens it by the button (the button itself comes with the start of a part).
	OpenByButton
)

// Valid reports a known mode.
func (m OpenMode) Valid() bool { return m == OpenWithPart || m == OpenAtTime || m == OpenByButton }

const (
	// MaxAfter bounds the big tasks one big task comes after.
	MaxAfter = 20
	// MaxSortOrder bounds the order number of a big task.
	MaxSortOrder = 10000
)

// Placement is where a big task stands in the event: its order, how it opens, when it closes (optional) and the big tasks
// it comes after (it opens for a team once the team finished all of them).
type Placement struct {
	SortOrder int32
	OpenMode  OpenMode
	// OpenAt is set exactly for OpenAtTime.
	OpenAt *time.Time
	// CloseAt is optional, after OpenAt when both are set.
	CloseAt *time.Time
	// After are the other big tasks of the same event this one comes after.
	After []uuid.UUID
}

// Validate checks the placement of the big task id on its own: the mode and its time, the closing time, and the list of
// the tasks it comes after (no repeat, not itself, at most MaxAfter). That the tasks belong to the event and that the
// list makes no cycle are checked where the other tasks are known (AfterCycle).
func (p Placement) Validate(id uuid.UUID) error {
	if !p.OpenMode.Valid() || p.SortOrder < 0 || p.SortOrder > MaxSortOrder {
		return ErrEventExercisePlacementInvalid.Err()
	}
	if (p.OpenMode == OpenAtTime) != (p.OpenAt != nil) {
		return ErrEventExercisePlacementInvalid.Err()
	}
	if p.OpenAt != nil && p.CloseAt != nil && !p.OpenAt.Before(*p.CloseAt) {
		return ErrEventExercisePlacementInvalid.Err()
	}
	if len(p.After) > MaxAfter {
		return ErrEventExerciseAfterInvalid.Err()
	}
	seen := make(map[uuid.UUID]struct{}, len(p.After))
	for _, other := range p.After {
		if other == id || other == uuid.Nil {
			return ErrEventExerciseAfterInvalid.Err()
		}
		if _, repeated := seen[other]; repeated {
			return ErrEventExerciseAfterInvalid.Err()
		}
		seen[other] = struct{}{}
	}
	return nil
}

// AfterCycle reports whether giving the big task id the list after as the tasks it comes after would close a cycle.
// edges holds, for every other big task of the event, the tasks it comes after; the entry of id itself is ignored.
func AfterCycle(edges map[uuid.UUID][]uuid.UUID, id uuid.UUID, after []uuid.UUID) bool {
	visited := map[uuid.UUID]bool{}
	var reaches func(from uuid.UUID) bool
	reaches = func(from uuid.UUID) bool {
		if from == id {
			return true
		}
		if visited[from] {
			return false
		}
		visited[from] = true
		for _, next := range edges[from] {
			if reaches(next) {
				return true
			}
		}
		return false
	}
	for _, other := range after {
		if reaches(other) {
			return true
		}
	}
	return false
}

// CanPress says the button of this big task may be pressed: it is active and opens by the button.
func (e EventExercise) CanPress() error {
	if err := e.EnsureActive(); err != nil {
		return err
	}
	if e.OpenMode != OpenByButton {
		return ErrEventExerciseNotByButton.Err()
	}
	return nil
}

// IsOpen is the read rule: is the big task open for the teams at now. By the button it is open when OpenedAt is set and
// not in the future; at a time, when OpenAt has come; with its part it is open as far as this task goes (the part
// decides). The closing time and the "after" links are not part of this rule.
func (e EventExercise) IsOpen(now time.Time) bool {
	switch e.OpenMode {
	case OpenByButton:
		return e.OpenedAt != nil && !e.OpenedAt.After(now)
	case OpenAtTime:
		return e.OpenAt != nil && !e.OpenAt.After(now)
	default:
		return true
	}
}

// IsClosed is the other half of the read rule: the closing time has come (CloseAt set and not in the future). A closed
// big task is read-only for the teams; the access rule decides what that means.
func (e EventExercise) IsClosed(now time.Time) bool {
	return e.CloseAt != nil && !e.CloseAt.After(now)
}
