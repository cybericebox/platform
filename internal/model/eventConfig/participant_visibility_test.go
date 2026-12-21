package eventConfigModel

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestParticipantVisibilitySettings(t *testing.T) {
	defaults := DefaultResultsSettings()
	if defaults.SolvesVisibility != SolvesNames || !defaults.ShowOwnPoints || defaults.ResultsDetail != DetailFull || defaults.TeamDetail != TeamDetailNormal {
		t.Fatalf("new events show today's behavior: %+v", defaults)
	}
	for _, tc := range []struct {
		solves SolvesVisibility
		detail ResultsDetail
		valid  bool
	}{
		{SolvesNames, DetailFull, true}, {SolvesCount, DetailTotals, true}, {SolvesHidden, DetailFull, true},
		{"", "", true}, // a legacy zero value is the default
		{"everyone", DetailFull, false}, {SolvesNames, "partial", false},
	} {
		c := NewEventConfig(uuid.Must(uuid.NewV7()), time.Now())
		in := DefaultResultsSettings()
		in.SolvesVisibility, in.ResultsDetail = tc.solves, tc.detail
		err := c.SetResultsSettings(VisibilityPublic, in, time.Now(), uuid.Nil)
		if (err == nil) != tc.valid {
			t.Errorf("solves=%q detail=%q: err = %v, valid = %v", tc.solves, tc.detail, err, tc.valid)
		}
		if tc.valid && (!c.Results.SolvesVisibility.Valid() || c.Results.SolvesVisibility == "" || c.Results.ResultsDetail == "") {
			t.Errorf("a saved setting is never empty: %+v", c.Results)
		}
	}
	if !SolvesNames.ShowsNames() || SolvesCount.ShowsNames() || !SolvesCount.ShowsCount() || SolvesHidden.ShowsCount() || !SolvesVisibility("").ShowsNames() {
		t.Fatal("solves visibility levels")
	}
}
