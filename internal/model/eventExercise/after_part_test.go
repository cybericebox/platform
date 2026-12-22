package eventExerciseModel

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestCheckAfterPart(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	one, two := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	part := func(id *uuid.UUID, chosen bool, opens time.Duration) AfterPart {
		return AfterPart{ID: id, Chosen: chosen, OpensAt: now.Add(opens)}
	}
	for _, c := range []struct {
		name        string
		task, after AfterPart
		ok          bool
	}{
		{"whole event waits for whole event", part(nil, false, 0), part(nil, false, 0), true},
		{"a part waits for a whole-event task", part(&one, true, 0), part(nil, false, 0), true},
		{"the same part, chosen teams", part(&one, true, 0), part(&one, true, 0), true},
		{"another part for chosen teams", part(&one, true, 0), part(&two, true, -time.Hour), false},
		{"another part for chosen teams, from the whole event", part(nil, false, 0), part(&two, true, -time.Hour), false},
		{"a part for everybody that is earlier", part(&one, true, 0), part(&two, false, -time.Hour), true},
		{"a part for everybody that begins together", part(&one, true, 0), part(&two, false, 0), true},
		{"a part for everybody that begins later", part(&one, true, 0), part(&two, false, time.Hour), false},
		{"a whole-event task waits for a part for everybody", part(nil, false, 0), part(&two, false, time.Hour), true},
	} {
		if err := CheckAfterPart(c.task, c.after); (err == nil) != c.ok {
			t.Errorf("%s: err = %v, want ok=%v", c.name, err, c.ok)
		}
	}
}
