package eventExerciseModel

import (
	"time"

	"github.com/gofrs/uuid"
)

// AfterPart is the part of a big task as far as the order of the big tasks cares: nil ID is a whole-event task; Chosen is a part for
// chosen teams; OpensAt is when the part begins.
type AfterPart struct {
	ID      *uuid.UUID
	Chosen  bool
	OpensAt time.Time
}

// CheckAfterPart says a big task of the part task may wait for a big task of the part after. Every team that sees the task must see
// the one it waits for and be able to finish it first: a whole-event task, a task of the same part, or a task of a part for
// everybody that does not begin later. A part for chosen teams other than its own is never a place to wait for: some team of the
// task does not take part in it and could never finish it.
func CheckAfterPart(task, after AfterPart) error {
	switch {
	case after.ID == nil:
		return nil
	case task.ID != nil && *task.ID == *after.ID:
		return nil
	case after.Chosen:
		return ErrEventExerciseAfterPart.Err()
	case task.ID != nil && after.OpensAt.After(task.OpensAt):
		return ErrEventExerciseAfterPart.Err()
	}
	return nil
}
