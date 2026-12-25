package eventExerciseModel

import (
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func ids(n int) []uuid.UUID {
	out := make([]uuid.UUID, n)
	for i := range out {
		out[i] = uuid.Must(uuid.NewV7())
	}
	return out
}

func TestPlacementValidate(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	other := uuid.Must(uuid.NewV7())
	at := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	before, after := at.Add(-time.Hour), at.Add(time.Hour)
	for _, tc := range []struct {
		name string
		p    Placement
		want error
	}{
		{"defaults", Placement{}, nil},
		{"button", Placement{Showing: Showing{OpenMode: OpenByButton}, SortOrder: 3}, nil},
		{"at a time", Placement{Showing: Showing{OpenMode: OpenAtTime, OpenAt: &at, CloseAt: &after}}, nil},
		{"closes without an opening time", Placement{Showing: Showing{CloseAt: &after}}, nil},
		{"after one", Placement{After: []uuid.UUID{other}}, nil},
		{"unknown mode", Placement{Showing: Showing{OpenMode: 7}}, ErrEventExercisePlacementInvalid.Err()},
		{"not chosen", Placement{Showing: Showing{OpenMode: OpenNotChosen}}, nil},
		{"after the start", Placement{Showing: Showing{OpenMode: OpenAfterStart, OpenAfterSeconds: new(int32(600)), CloseAfterSeconds: new(int32(60))}}, nil},
		{"after the start without the time", Placement{Showing: Showing{OpenMode: OpenAfterStart}}, ErrEventExercisePlacementInvalid.Err()},
		{"two ends", Placement{Showing: Showing{CloseAt: &after, CloseAfterSeconds: new(int32(60))}}, ErrEventExercisePlacementInvalid.Err()},
		{"a zero end", Placement{Showing: Showing{CloseAfterSeconds: new(int32(0))}}, ErrEventExercisePlacementInvalid.Err()},
		{"negative order", Placement{SortOrder: -1}, ErrEventExercisePlacementInvalid.Err()},
		{"order too big", Placement{SortOrder: MaxSortOrder + 1}, ErrEventExercisePlacementInvalid.Err()},
		{"at a time without the time", Placement{Showing: Showing{OpenMode: OpenAtTime}}, ErrEventExercisePlacementInvalid.Err()},
		{"a time without the mode", Placement{Showing: Showing{OpenAt: &at}}, ErrEventExercisePlacementInvalid.Err()},
		{"button with a time", Placement{Showing: Showing{OpenMode: OpenByButton, OpenAt: &at}}, ErrEventExercisePlacementInvalid.Err()},
		{"closes before it opens", Placement{Showing: Showing{OpenMode: OpenAtTime, OpenAt: &at, CloseAt: &before}}, ErrEventExercisePlacementInvalid.Err()},
		{"closes when it opens", Placement{Showing: Showing{OpenMode: OpenAtTime, OpenAt: &at, CloseAt: &at}}, ErrEventExercisePlacementInvalid.Err()},
		{"after itself", Placement{After: []uuid.UUID{id}}, ErrEventExerciseAfterInvalid.Err()},
		{"after nothing", Placement{After: []uuid.UUID{uuid.Nil}}, ErrEventExerciseAfterInvalid.Err()},
		{"after a repeat", Placement{After: []uuid.UUID{other, other}}, ErrEventExerciseAfterInvalid.Err()},
		{"after too many", Placement{After: ids(MaxAfter + 1)}, ErrEventExerciseAfterInvalid.Err()},
		{"after the most", Placement{After: ids(MaxAfter)}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.p.Validate(id)
			if tc.want == nil && err != nil || tc.want != nil && !errors.Is(err, tc.want) {
				t.Fatalf("Validate = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestAfterCycle(t *testing.T) {
	a, b, c, d := ids(4)[0], uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	// b comes after a, c comes after b: a < b < c.
	edges := map[uuid.UUID][]uuid.UUID{b: {a}, c: {b}}
	for _, tc := range []struct {
		name  string
		id    uuid.UUID
		after []uuid.UUID
		cycle bool
	}{
		{"a free task after the end of the chain", d, []uuid.UUID{c}, false},
		{"the head after nothing", a, nil, false},
		{"the head after the tail closes the chain", a, []uuid.UUID{c}, true},
		{"the head after the middle", a, []uuid.UUID{b}, true},
		{"the middle after the tail", b, []uuid.UUID{c}, true},
		{"the tail after the head is the same order", c, []uuid.UUID{a}, false},
		{"after two tasks of the chain", d, []uuid.UUID{a, c}, false},
		{"after itself", d, []uuid.UUID{d}, true},
	} {
		if got := AfterCycle(edges, tc.id, tc.after); got != tc.cycle {
			t.Errorf("%s: AfterCycle = %v, want %v", tc.name, got, tc.cycle)
		}
	}
	// The stored list of the task itself is replaced by the new one, so it never counts.
	edges[a] = []uuid.UUID{c}
	if AfterCycle(edges, a, nil) {
		t.Error("a task whose list is being replaced by an empty one has no cycle")
	}
}

func TestOpenModeValid(t *testing.T) {
	for _, m := range []OpenMode{OpenWithPart, OpenAtTime, OpenByButton, OpenAfterStart, OpenNotChosen} {
		if !m.Valid() {
			t.Errorf("%d must be valid", m)
		}
	}
	if OpenMode(5).Valid() || OpenMode(-1).Valid() {
		t.Error("an unknown mode must not be valid")
	}
}

func TestEventExerciseIsOpen(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	past, future := now.Add(-time.Minute), now.Add(time.Minute)
	for _, tc := range []struct {
		name string
		e    EventExercise
		want bool
	}{
		{"button not pressed", EventExercise{OpenMode: OpenByButton}, false},
		{"button pressed", EventExercise{OpenMode: OpenByButton, OpenedAt: &past}, true},
		{"button pressed at this moment", EventExercise{OpenMode: OpenByButton, OpenedAt: &now}, true},
		{"button press in the future", EventExercise{OpenMode: OpenByButton, OpenedAt: &future}, false},
		{"time has come", EventExercise{OpenMode: OpenAtTime, OpenAt: &past}, true},
		{"time has not come", EventExercise{OpenMode: OpenAtTime, OpenAt: &future}, false},
		{"with its part", EventExercise{}, true},
	} {
		if got := tc.e.IsOpen(now); got != tc.want {
			t.Errorf("%s: IsOpen = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestEventExerciseIsClosed(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	past, future := now.Add(-time.Minute), now.Add(time.Minute)
	if (EventExercise{}).IsClosed(now) || (EventExercise{CloseAt: &future}).IsClosed(now) {
		t.Error("no closing time or one to come is not closed")
	}
	if !(EventExercise{CloseAt: &past}).IsClosed(now) || !(EventExercise{CloseAt: &now}).IsClosed(now) {
		t.Error("a closing time that has come is closed")
	}
}
