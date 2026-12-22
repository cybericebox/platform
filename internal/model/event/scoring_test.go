package eventModel

import (
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func TestScoringProfileExposesLifecycleEligibility(t *testing.T) {
	if _, ok := reflect.TypeOf(ScoringProfile{}).MethodByName("ValidateFor"); !ok {
		t.Fatal("scoring profile must validate whether an event lifecycle permits it")
	}
}

func TestScoringProfileEligibilityAndForcedPrecedence(t *testing.T) {
	publishAt := time.Date(2026, 7, 1, 9, 0, 0, 0, time.UTC)
	startAt := publishAt.Add(time.Hour)
	rolling, err := NewLifecycle(JoinPolicyRolling, publishAt, startAt, nil, nil, nil)
	if err != nil {
		t.Fatalf("NewLifecycle: %v", err)
	}
	popularity := ScoringProfile{Mode: ScoringPopularityCurve, MinPercent: 20, FloorAtPercent: 50}
	if err := popularity.ValidateFor(rolling); !errors.Is(err, ErrEventScoringProfileInvalid.Err()) {
		t.Fatalf("rolling event must reject popularity scoring, got %v", err)
	}
	local := ScoringProfile{Mode: ScoringTimeDecay, MinPercent: 25, FloorAtPercent: 100}
	if got := ResolveScoringProfile(popularity, &local, false); got != local {
		t.Fatalf("local profile must override event default: got %+v", got)
	}
	if got := ResolveScoringProfile(popularity, &local, true); got != popularity {
		t.Fatalf("forced event profile must win: got %+v", got)
	}
}

func TestPopularityCurveReachesConfiguredBounds(t *testing.T) {
	profile := ScoringProfile{Mode: ScoringPopularityCurve, MinPercent: 20, FloorAtPercent: 40}
	if got := profile.AwardPopularity(500, 0, 100); got != 500 {
		t.Fatalf("zero solves = %d, want 500", got)
	}
	if got := profile.AwardPopularity(500, 40, 100); got != 100 {
		t.Fatalf("40 percent solves = %d, want 100", got)
	}
}

func TestFirstSolvesLadderFixesAwardByRank(t *testing.T) {
	profile := ScoringProfile{Mode: ScoringFirstSolvesLadder, MinPercent: 20, FloorAtPercent: 50}
	if got := profile.AwardFirstSolve(500, 1, 100); got != 500 {
		t.Fatalf("first solve = %d, want 500", got)
	}
	if got := profile.AwardFirstSolve(500, 50, 100); got != 100 {
		t.Fatalf("floor rank = %d, want 100", got)
	}
}

func TestTimeDecayUsesEventDuration(t *testing.T) {
	profile := ScoringProfile{Mode: ScoringTimeDecay, MinPercent: 20}
	duration := 2 * time.Hour
	if got := profile.AwardTime(500, 0, duration); got != 500 {
		t.Fatalf("at start = %d, want 500", got)
	}
	if got := profile.AwardTime(500, duration, duration); got != 100 {
		t.Fatalf("at finish = %d, want 100", got)
	}
}

func TestScoringProfileBounds(t *testing.T) {
	finish := fixedNow.Add(time.Hour)
	lifecycle := Lifecycle{JoinPolicy: JoinPolicyLockedAtStart, FinishAt: &finish}
	for _, mode := range []ScoringMode{ScoringStatic, ScoringPopularityCurve, ScoringFirstSolvesLadder, ScoringTimeDecay} {
		for _, percent := range []int32{0, 100} {
			if err := (ScoringProfile{Mode: mode, MinPercent: percent, FloorAtPercent: 50}).ValidateFor(lifecycle); err != nil {
				t.Errorf("mode %d minimum %d percent: %v", mode, percent, err)
			}
		}
		for _, percent := range []int32{-1, 101} {
			e := Event{Lifecycle: lifecycle, UpdatedAt: fixedNow.Add(-time.Hour)}
			err := e.UpdateScoringProfile(ScoringProfile{Mode: mode, MinPercent: percent, FloorAtPercent: 50}, true, uuid.Nil, fixedNow)
			if !errors.Is(err, ErrEventScoringProfileInvalid.Err()) || e.ForceEventScoring || !e.UpdatedAt.Equal(fixedNow.Add(-time.Hour)) {
				t.Errorf("mode %d minimum %d percent must be rejected without mutation: %+v %v", mode, percent, e, err)
			}
		}
	}
	if err := (ScoringProfile{Mode: ScoringTimeDecay + 1, FloorAtPercent: 50}).ValidateFor(lifecycle); err == nil {
		t.Error("an unknown mode is taken")
	}
}

func TestStaticScoringAwardsTheTaskPoints(t *testing.T) {
	if got := AwardPoints(ScoringProfile{Mode: ScoringStatic}, 250, 1, 1, 0, 0, time.Hour); got != 250 {
		t.Fatalf("static award = %d, want 250", got)
	}
}
