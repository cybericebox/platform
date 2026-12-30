package event

import (
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
)

// Why participants see no task when a part opens.
const (
	EmptyNoModules = "no_modules" // there are no modules for the part
	EmptyNotChosen = "not_chosen" // nobody chose when to show them
	EmptyLater     = "later"      // the first tasks are planned to show later
	EmptyByButton  = "by_button"  // they wait for the button "show"
	EmptyHidden    = "hidden"     // every task is hidden one by one
)

// EmptyOpening says that a part opens, or has opened, with nothing to solve.
type EmptyOpening struct {
	// PartID is nil for an event without parts; PartName is the organiser's, possibly empty.
	PartID   *uuid.UUID
	PartName string
	// Since is the opening of the part.
	Since  time.Time
	Reason string
	// OpensAt is when the first tasks show (reason "later").
	OpensAt   *time.Time
	ModuleIDs []uuid.UUID
}

// moduleOpening is one moment tasks are expected: a part of the event, or the event itself when it has none.
type moduleOpening struct {
	partID   *uuid.UUID
	name     string
	number   int
	at       time.Time
	closesAt *time.Time
	// waiting: the part starts by the button and nobody pressed it; "at" is the plan.
	waiting bool
}

func (o moduleOpening) key() uuid.UUID {
	if o.partID == nil {
		return uuid.Nil
	}
	return *o.partID
}

func (o moduleOpening) over(now time.Time) bool { return o.closesAt != nil && !now.Before(*o.closesAt) }

// moment is when the board of the opening is judged: at the opening while it is ahead, now once it has come.
func (o moduleOpening) moment(now time.Time) time.Time {
	if o.at.After(now) {
		return o.at
	}
	return now
}

// moduleOpenings lists the openings of the event, the parts in the order of time.
func moduleOpenings(lifecycle eventModel.Lifecycle, stages []eventModel.Stage) []moduleOpening {
	if len(stages) == 0 {
		return []moduleOpening{{at: lifecycle.StartAt, closesAt: lifecycle.FinishAt,
			waiting: lifecycle.StartMode == eventModel.StartByButton && !lifecycle.Pressed()}}
	}
	out := make([]moduleOpening, 0, len(stages))
	for i, stage := range stages {
		id := stage.ID
		out = append(out, moduleOpening{partID: &id, name: stage.Name, number: i + 1, at: stage.OpensAt, closesAt: stage.ClosesAt,
			waiting: stage.StartMode == eventModel.StartByButton && !stage.Pressed()})
	}
	return out
}

// shownAt is when the module shows, counted from the opening of its part (of the event for a module without one); false
// while nobody knows (the button "show", no time chosen).
func shownAt(m eventChallengeRepo.ModuleShowing, base time.Time) (time.Time, bool) {
	switch m.OpenMode {
	case eventExerciseModel.OpenWithPart:
		return base, true
	case eventExerciseModel.OpenAtTime:
		if m.OpenAt != nil && m.OpenAt.After(base) {
			return *m.OpenAt, true
		}
		return base, true
	case eventExerciseModel.OpenByButton:
		if m.OpenedAt != nil {
			return *m.OpenedAt, true
		}
	case eventExerciseModel.OpenAfterStart:
		if m.OpenAfterSeconds != nil {
			return base.Add(time.Duration(*m.OpenAfterSeconds) * time.Second), true
		}
	}
	return time.Time{}, false
}

// emptyOpening is nil when at least one task of the part, or of the whole event, is on the board at the moment of the
// opening. A module whose own end has passed stays on the board (read only), so it counts.
func emptyOpening(modules []eventChallengeRepo.ModuleShowing, openings []moduleOpening, o moduleOpening, now time.Time) *EmptyOpening {
	moment := o.moment(now)
	out := &EmptyOpening{PartID: o.partID, PartName: o.name, Since: o.at, ModuleIDs: []uuid.UUID{}}
	var later, byButton, notChosen, hidden []uuid.UUID
	for _, m := range modules {
		if m.StageID != nil && (o.partID == nil || *m.StageID != *o.partID) {
			continue
		}
		base := openings[0].at
		if m.StageID != nil {
			base = o.at
		}
		at, known := shownAt(m, base)
		switch {
		case m.OpenMode == eventExerciseModel.OpenNotChosen:
			notChosen = append(notChosen, m.ID)
		case m.Tasks == 0:
			hidden = append(hidden, m.ID)
		case !known:
			byButton = append(byButton, m.ID)
		case !at.After(moment):
			return nil
		default:
			later = append(later, m.ID)
			if out.OpensAt == nil || at.Before(*out.OpensAt) {
				first := at
				out.OpensAt = &first
			}
		}
	}
	switch {
	case len(later) > 0:
		out.Reason, out.ModuleIDs = EmptyLater, later
	case len(byButton) > 0:
		out.Reason, out.ModuleIDs = EmptyByButton, byButton
	case len(notChosen) > 0:
		out.Reason, out.ModuleIDs = EmptyNotChosen, notChosen
	case len(hidden) > 0:
		out.Reason, out.ModuleIDs = EmptyHidden, hidden
	default:
		out.Reason = EmptyNoModules
	}
	return out
}

// emptyNow is the first opening with an empty board that the organisers can still act on: one that has come and is not
// over, or the next one within a day.
func emptyNow(modules []eventChallengeRepo.ModuleShowing, lifecycle eventModel.Lifecycle, stages []eventModel.Stage, now time.Time) *EmptyOpening {
	if !lifecycle.Configured || lifecycle.Status(now) >= eventModel.LifecycleFinished {
		return nil
	}
	openings := moduleOpenings(lifecycle, stages)
	for _, o := range openings {
		if o.over(now) || o.at.Sub(now) > moduleNoticeDay {
			continue
		}
		if empty := emptyOpening(modules, openings, o, now); empty != nil {
			return empty
		}
	}
	return nil
}
