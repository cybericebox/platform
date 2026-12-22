package eventModel

import "testing"

func TestOnlyAFlagScoresDynamicallyAndTheTaskValueIsItsMaximum(t *testing.T) {
	event := ScoringProfile{Mode: ScoringPopularityCurve, MinPoints: 100, MaxPoints: 900, FloorAtPercent: 50}
	local := ScoringProfile{Mode: ScoringTimeDecay, MinPoints: 50, MaxPoints: 400, FloorAtPercent: 100}
	for name, tc := range map[string]struct {
		got, want ScoringProfile
	}{
		"not a flag":              {TaskScoringProfile(event, &local, false, false, 300), ScoringProfile{Mode: ScoringStatic}},
		"the event's profile":     {TaskScoringProfile(event, nil, false, true, 300), ScoringProfile{Mode: ScoringPopularityCurve, MinPoints: 100, MaxPoints: 300, FloorAtPercent: 50}},
		"below the event minimum": {TaskScoringProfile(event, nil, false, true, 60), ScoringProfile{Mode: ScoringPopularityCurve, MinPoints: 60, MaxPoints: 60, FloorAtPercent: 50}},
		"the task's own profile":  {TaskScoringProfile(event, &local, false, true, 300), local},
		"forced":                  {TaskScoringProfile(event, &local, true, true, 300), ScoringProfile{Mode: ScoringPopularityCurve, MinPoints: 100, MaxPoints: 300, FloorAtPercent: 50}},
	} {
		if tc.got != tc.want {
			t.Errorf("%s: %+v, want %+v", name, tc.got, tc.want)
		}
	}
	if DefaultPointsTable().Validate() != nil {
		t.Fatal("the default table is refused")
	}
	if (PointsTable{}).Validate() == nil {
		t.Fatal("an empty table is taken")
	}
}
