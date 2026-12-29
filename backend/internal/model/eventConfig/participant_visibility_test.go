package eventConfigModel

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestParticipantVisibilitySettings(t *testing.T) {
	defaults := DefaultResultsSettings()
	if defaults.SolvesVisibility != SolvesNames || defaults.TeamDetail != TeamDetailNormal || defaults.FreezeStartMode != FreezeStartBeforeFinish {
		t.Fatalf("new events show today's behavior: %+v", defaults)
	}
	for _, tc := range []struct {
		solves SolvesVisibility
		valid  bool
	}{
		{SolvesNames, true}, {SolvesCount, true}, {SolvesHidden, true},
		{"", true}, // a legacy zero value is the default
		{"everyone", false},
	} {
		c := NewEventConfig(uuid.Must(uuid.NewV7()), time.Now())
		in := DefaultResultsSettings()
		in.SolvesVisibility = tc.solves
		err := c.SetResultsSettings(VisibilityPublic, in, time.Now(), uuid.Nil)
		if (err == nil) != tc.valid {
			t.Errorf("solves=%q: err = %v, valid = %v", tc.solves, err, tc.valid)
		}
		if tc.valid && (!c.Results.SolvesVisibility.Valid() || c.Results.SolvesVisibility == "") {
			t.Errorf("a saved setting is never empty: %+v", c.Results)
		}
	}
	if !SolvesNames.ShowsNames() || SolvesCount.ShowsNames() || !SolvesCount.ShowsCount() || SolvesHidden.ShowsCount() || !SolvesVisibility("").ShowsNames() {
		t.Fatal("solves visibility levels")
	}
}

func TestFreezeStartsAtOneMoment(t *testing.T) {
	finish := time.Date(2026, 9, 29, 18, 0, 0, 0, time.UTC)
	fixed := finish.Add(-3 * time.Hour)
	before := ResultsSettings{FreezeEnabled: true, FreezeMinutes: 60, FreezeEndMode: FreezeEndAtFinish}
	atTime := ResultsSettings{FreezeEnabled: true, FreezeMinutes: 60, FreezeStartMode: FreezeStartAtTime, FreezeAt: &fixed, FreezeEndMode: FreezeEndAtFinish}
	if got := before.FrozenAt(&finish); got == nil || !got.Equal(finish.Add(-time.Hour)) {
		t.Fatalf("minutes before the finish: %v", got)
	}
	if got := before.FrozenAt(nil); got != nil || before.FreezeActive(nil, finish) {
		t.Fatalf("no end, nothing to count back from: %v", got)
	}
	// A fixed time works with and without an end; automatic mode ends at the finish when there is one.
	for _, end := range []*time.Time{&finish, nil} {
		if got := atTime.FrozenAt(end); got == nil || !got.Equal(fixed) {
			t.Fatalf("fixed time, end %v: %v", end, got)
		}
		if atTime.FreezeActive(end, fixed.Add(-time.Second)) || !atTime.FreezeActive(end, fixed) {
			t.Fatalf("fixed time, end %v: starts at the moment", end)
		}
	}
	if atTime.FreezeActive(&finish, finish) || !atTime.FreezeActive(nil, finish.Add(1000*time.Hour)) {
		t.Fatal("the freeze ends at the finish, and never by itself without one")
	}
	off := atTime
	off.FreezeEnabled = false
	if off.FrozenAt(&finish) != nil {
		t.Fatal("a freeze that is off has no moment")
	}
}

func TestSetResultsSettingsFreezeStart(t *testing.T) {
	c := NewEventConfig(uuid.Must(uuid.NewV7()), time.Now())
	at := time.Now()
	in := DefaultResultsSettings()
	in.FreezeEnabled, in.FreezeStartMode = true, FreezeStartAtTime
	if err := c.SetResultsSettings(VisibilityPublic, in, at, uuid.Nil); err == nil {
		t.Fatal("a fixed start needs the time")
	}
	in.FreezeAt = &at
	if err := c.SetResultsSettings(VisibilityPublic, in, at, uuid.Nil); err != nil || c.Results.FreezeAt == nil {
		t.Fatalf("fixed start: %v %+v", err, c.Results)
	}
	// The other way counts, the fixed time is only kept aside.
	finish := at.Add(2 * time.Hour)
	in.FreezeStartMode = FreezeStartBeforeFinish
	if err := c.SetResultsSettings(VisibilityPublic, in, at, uuid.Nil); err != nil || c.Results.FreezeAt == nil || !c.Results.FrozenAt(&finish).Equal(finish.Add(-time.Hour)) {
		t.Fatalf("only the chosen way counts: %v %+v", err, c.Results)
	}
	// A freeze that is off may wait for its time.
	in.FreezeEnabled, in.FreezeStartMode, in.FreezeAt = false, FreezeStartAtTime, nil
	if err := c.SetResultsSettings(VisibilityPublic, in, at, uuid.Nil); err != nil {
		t.Fatalf("a disabled freeze without a time: %v", err)
	}
}
