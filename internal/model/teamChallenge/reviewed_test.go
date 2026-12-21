package teamChallengeModel

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestNewReviewedHasNoExpectedFlag(t *testing.T) {
	event, team, challenge := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	snapshot := json.RawMessage(`{"name":"report"}`)
	value, err := NewReviewed(event, team, challenge, 0, snapshot, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if value.ExpectedFlag != "" || value.Readiness != ReadinessPreparing {
		t.Fatalf("NewReviewed = %+v, want no expected flag and a preparing team challenge", value)
	}
	if _, err = New(event, team, challenge, 0, snapshot, "", time.Now()); err == nil {
		t.Fatal("an ordinary team challenge still needs its expected flag")
	}
	if _, err = NewReviewed(uuid.Nil, team, challenge, 0, snapshot, time.Now()); err == nil {
		t.Fatal("the identity is still checked")
	}
}
