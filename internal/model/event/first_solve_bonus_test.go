package eventModel

import "testing"

func TestUpdateFirstSolveBonus(t *testing.T) {
	var e Event
	if err := e.UpdateFirstSolveBonus([3]int32{10, 5, 3}); err != nil || e.FirstSolveBonus != [3]int32{10, 5, 3} {
		t.Fatalf("valid percents: %v %v", err, e.FirstSolveBonus)
	}
	for _, percents := range [][3]int32{{-1, 0, 0}, {10, 101, 0}} {
		if err := e.UpdateFirstSolveBonus(percents); err == nil {
			t.Errorf("%v accepted", percents)
		}
	}
	if e.FirstSolveBonus != [3]int32{10, 5, 3} {
		t.Errorf("a refused change was kept: %v", e.FirstSolveBonus)
	}
}
