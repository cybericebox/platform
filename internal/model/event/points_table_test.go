package eventModel

import "testing"

func TestOnlyAFlagScoresDynamicallyDownToAShareOfItsPoints(t *testing.T) {
	event := ScoringProfile{Mode: ScoringPopularityCurve, MinPercent: 20, FloorAtPercent: 50}
	local := ScoringProfile{Mode: ScoringTimeDecay, MinPercent: 50, FloorAtPercent: 100}
	for name, tc := range map[string]struct {
		got, want ScoringProfile
	}{
		"not a flag":             {TaskScoringProfile(event, &local, false, false), ScoringProfile{Mode: ScoringStatic}},
		"the event's profile":    {TaskScoringProfile(event, nil, false, true), event},
		"the task's own profile": {TaskScoringProfile(event, &local, false, true), local},
		"forced":                 {TaskScoringProfile(event, &local, true, true), event},
	} {
		if tc.got != tc.want {
			t.Errorf("%s: %+v, want %+v", name, tc.got, tc.want)
		}
	}
	// The minimum is a share of each task's own points, rounded.
	for points, want := range map[int32]int32{50: 10, 500: 100, 33: 7} {
		if got := event.MinPoints(points); got != want {
			t.Errorf("minimum of %d: %d, want %d", points, got, want)
		}
	}
	if DefaultPointsTable().Validate() != nil {
		t.Fatal("the default table is refused")
	}
	if (PointsTable{}).Validate() == nil {
		t.Fatal("an empty table is taken")
	}
}
