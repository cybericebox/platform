package eventConfigModel

import (
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestPartialPointsAreChosenBeforeTheStart(t *testing.T) {
	now, by := time.Now(), uuid.Must(uuid.NewV4())
	c := EventConfig{}
	if err := c.SetPartialPoints(true, false, now, by); err != nil || !c.PartialPoints {
		t.Fatalf("before the start: %v, %v", c.PartialPoints, err)
	}
	if err := c.SetPartialPoints(true, true, now, by); err != nil {
		t.Errorf("the current value after the start: %v", err)
	}
	if err := c.SetPartialPoints(false, true, now, by); !errors.Is(err, ErrPartialPointsLocked.Err()) || !c.PartialPoints {
		t.Errorf("a change after the start: %v, %v", c.PartialPoints, err)
	}
}
