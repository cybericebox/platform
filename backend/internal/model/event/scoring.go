package eventModel

import (
	"math"
	"time"
)

type ScoringMode int16

const (
	ScoringStatic ScoringMode = iota
	ScoringPopularityCurve
	ScoringFirstSolvesLadder
	ScoringTimeDecay
)

// MaxTaskPoints bounds newly authored per-task scores, never event totals or
// the scoring of historical records loaded from the repository.
const MaxTaskPoints int32 = 999

// DefaultMinPercent is the share of a task's maximum a dynamic mode does not go below, unless told otherwise.
const DefaultMinPercent int32 = 20

// ScoringProfile is how the value of a task moves. The maximum is always the task's own points (the points table's or
// the value set by hand); MinPercent is the lowest share of it a dynamic mode awards. FloorAtPercent is the share of
// the fixed population (of the event's duration for a ladder) at which that lowest value is reached.
type ScoringProfile struct {
	Mode           ScoringMode
	MinPercent     int32
	FloorAtPercent int32
}

// MinPoints is the lowest value of a task worth max points under the profile, rounded.
func (p ScoringProfile) MinPoints(max int32) int32 {
	return int32(math.Round(float64(max) * float64(p.MinPercent) / 100))
}

// ResolveScoringProfile applies the non-destructive precedence rule: an event
// force flag wins over a local override, but never removes that override.
func ResolveScoringProfile(eventProfile ScoringProfile, localProfile *ScoringProfile, forceEvent bool) ScoringProfile {
	if forceEvent || localProfile == nil {
		return eventProfile
	}
	return *localProfile
}

// TaskScoringProfile is the profile one task scores by. Only a task answered by a flag scores dynamically: every other
// one is worth its own points.
func TaskScoringProfile(eventProfile ScoringProfile, localProfile *ScoringProfile, forceEvent, flag bool) ScoringProfile {
	if !flag {
		return ScoringProfile{Mode: ScoringStatic}
	}
	return ResolveScoringProfile(eventProfile, localProfile, forceEvent)
}

// Normalized drops parameters a mode does not use: static scoring and time decay ignore
// FloorAtPercent (stored as 100), so a client may omit it (E7).
func (p ScoringProfile) Normalized() ScoringProfile {
	if (p.Mode == ScoringStatic || p.Mode == ScoringTimeDecay) && (p.FloorAtPercent < 1 || p.FloorAtPercent > 100) {
		p.FloorAtPercent = 100
	}
	return p
}

// ValidateFor verifies both the profile's own parameters and whether its
// algorithm can be applied to the configured event lifecycle.
func (p ScoringProfile) ValidateFor(lifecycle Lifecycle) error {
	invalid := ErrEventScoringProfileInvalid.Err()
	if p.Mode < ScoringStatic || p.Mode > ScoringTimeDecay || p.MinPercent < 0 || p.MinPercent > 100 {
		return invalid
	}
	if p.Mode == ScoringStatic {
		return nil
	}
	if p.FloorAtPercent < 1 || p.FloorAtPercent > 100 {
		return invalid
	}
	if (p.Mode == ScoringPopularityCurve || p.Mode == ScoringFirstSolvesLadder) && lifecycle.JoinPolicy != JoinPolicyLockedAtStart {
		return ErrEventScoringNeedsLockedJoin.Err()
	}
	if p.Mode == ScoringTimeDecay && lifecycle.FinishAt == nil {
		return ErrEventScoringNeedsPartEnd.Err()
	}
	return nil
}

// ValidateParts checks what the profile needs from the parts: time decay runs to an end, so the last part must have one
// (the closing of the event is not an end of the game to measure against).
func (p ScoringProfile) ValidateParts(stages []Stage) error {
	if p.Mode != ScoringTimeDecay {
		return nil
	}
	ordered := sortedStages(stages)
	if len(ordered) > 0 && ordered[len(ordered)-1].ClosesAt == nil {
		return ErrEventScoringNeedsPartEnd.Err()
	}
	return nil
}

// LastPartOpen reports whether the last part has no end.
func LastPartOpen(stages []Stage) bool {
	ordered := sortedStages(stages)
	return len(ordered) > 0 && ordered[len(ordered)-1].ClosesAt == nil
}

func (p ScoringProfile) AwardPopularity(max, solves, population int32) int32 {
	return p.interpolate(max, progress(solves, population, p.FloorAtPercent))
}

func (p ScoringProfile) AwardFirstSolve(max, rank, population int32) int32 {
	if rank < 1 {
		rank = 1
	}
	if population <= 0 || p.FloorAtPercent <= 0 {
		return p.MinPoints(max)
	}
	floorUnits := int32(math.Ceil(float64(population) * float64(p.FloorAtPercent) / 100))
	if floorUnits <= 1 {
		return p.MinPoints(max)
	}
	return p.interpolate(max, float64(rank-1)/float64(floorUnits-1))
}

func (p ScoringProfile) AwardTime(max int32, elapsed, duration time.Duration) int32 {
	if duration <= 0 {
		return p.MinPoints(max)
	}
	return p.interpolate(max, float64(elapsed)/float64(duration))
}

func (p ScoringProfile) interpolate(max int32, value float64) int32 {
	value = math.Max(0, math.Min(1, value))
	// Smoothstep avoids an abrupt first and final-point change.
	value = value * value * (3 - 2*value)
	return int32(math.Round(float64(max) - float64(max-p.MinPoints(max))*value))
}

func progress(numerator, population, floorPercent int32) float64 {
	if population <= 0 || floorPercent <= 0 {
		return 1
	}
	floorUnits := float64(population) * float64(floorPercent) / 100
	if floorUnits <= 0 {
		return 1
	}
	return float64(numerator) / floorUnits
}
