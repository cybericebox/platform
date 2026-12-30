package eventModel

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/pkg/err"
)

// Parts of an event (the table is still called event_stages). An event's time is its list of parts: it starts when the
// first one opens and ends when the last one closes (Lifecycle.WithParts). Only the last part may have no end. A part
// controls the availability window of the exercise sets attached to it, may start by the button, and decides who takes part;
// everything else stays event-level. A set without a part belongs to the whole event: it is open from the start of the
// event to its end, the breaks between parts included. Order is time: parts never overlap, so opens_at is the order. After the press of the
// button opens_at / closes_at are the real window and planned_opens_at / planned_closes_at the plan.

const stageNameMaxLen = 100

// StagePhase is where a set stands relative to its stage at a moment. It mirrors the SQL function
// event_stage_phase, which every query uses; the two are tested against each other at each boundary.
type StagePhase int16

const (
	// StagePhaseUpcoming: before opens_at, the tasks are hidden and unreachable.
	StagePhaseUpcoming StagePhase = iota
	// StagePhaseOpen: inside the window (also every set without a stage).
	StagePhaseOpen
	_ // 2 was the phase of a returnable stage; it is never produced any more
	// StagePhaseClosed: after closes_at: visible, no submissions, hints or labs.
	StagePhaseClosed
)

// Reachable says a team may submit, unlock hints and use the lab in this phase.
func (p StagePhase) Reachable() bool { return p == StagePhaseOpen }

// Hidden says the task is not shown to participants at all.
func (p StagePhase) Hidden() bool { return p == StagePhaseUpcoming }

// Rated says a solve in this phase counts for the rating.
func (p StagePhase) Rated() bool { return p == StagePhaseOpen }

// PhaseOf is the phase of a part window at a moment. A part in the button mode that was not pressed has not opened,
// whatever its planned time says.
func PhaseOf(opensAt time.Time, closesAt *time.Time, mode StartMode, startedAt *time.Time, at time.Time) StagePhase {
	switch {
	case mode == StartByButton && startedAt == nil:
		return StagePhaseUpcoming
	case at.Before(opensAt):
		return StagePhaseUpcoming
	case closesAt == nil || at.Before(*closesAt):
		return StagePhaseOpen
	default:
		return StagePhaseClosed
	}
}

// StageKind is the type of a part: it decides its page and its dashboard.
type StageKind int16

const (
	// StageKindTasks: ordinary tasks (also an investigation or a training).
	StageKindTasks StageKind = iota
	// StageKindAttackDefense: the type exists and may be stored; the game does not, so the use case refuses it for now.
	StageKindAttackDefense
)

// Valid reports a known type.
func (k StageKind) Valid() bool { return k == StageKindTasks || k == StageKindAttackDefense }

// ParticipantsMode says who takes part in a part.
type ParticipantsMode int16

const (
	// ParticipantsEverybody: every admitted team.
	ParticipantsEverybody ParticipantsMode = iota
	// ParticipantsChosen: the teams of the list of the part (event_stage_teams).
	ParticipantsChosen
)

// Valid reports a known mode.
func (m ParticipantsMode) Valid() bool { return m == ParticipantsEverybody || m == ParticipantsChosen }

// StageState is the computed state of a stage itself (never stored).
type StageState string

const (
	StageUpcoming StageState = "upcoming"
	StageOpen     StageState = "open"
	StageClosed   StageState = "closed"
)

// Stage is one time-boxed stage of an event.
type Stage struct {
	LabRetentionMinutes *int32
	ID                  uuid.UUID
	EventID             uuid.UUID
	// Name is the organizer's text and the only name of the part anyone sees; empty when the organizer gave none.
	Name    string
	OpensAt time.Time
	// ClosesAt is nil for a last part with no end: it stays open until the event closes.
	ClosesAt *time.Time
	// Kind is the type of the part.
	Kind StageKind
	// StartMode / StartedAt / PlannedOpensAt / PlannedClosesAt / CountdownSeconds: the start by the button, as on the event.
	StartMode        StartMode
	StartedAt        *time.Time
	PlannedOpensAt   *time.Time
	PlannedClosesAt  *time.Time
	CountdownSeconds int
	// ClosedEarlyFrom is the end the part had when it was closed by hand: time-decay scoring keeps running to it.
	ClosedEarlyFrom *time.Time
	// ParticipantsMode: everybody, or the chosen teams (event_stage_teams).
	ParticipantsMode ParticipantsMode
	// KeepReadable: the tasks of a closed part stay readable (no answers, no machines).
	KeepReadable bool
	// RatingWeight is the weight of the part in the overall rating of the event: a whole number 0..100, 0 keeps the part out.
	RatingWeight int
	// SolvesVisibility / ShowOwnPoints / TeamDetail override the event's visibility settings in this part; nil inherits.
	SolvesVisibility *string
	ShowOwnPoints    *bool
	TeamDetail       *string
	CreatedAt        time.Time
	UpdatedAt        time.Time
}

// DefaultRatingWeight makes the parts of an event equal in the overall rating; MaxRatingWeight bounds a weight.
const (
	DefaultRatingWeight = 1
	MaxRatingWeight     = 100
)

// Window is the part as a start and an end for the start by the button.
func (s Stage) Window() RunWindow {
	return RunWindow{StartMode: s.StartMode, StartAt: s.OpensAt, EndAt: cloneTime(s.ClosesAt), StartedAt: s.StartedAt,
		PlannedStartAt: s.PlannedOpensAt, PlannedEndAt: s.PlannedClosesAt, CountdownSeconds: s.CountdownSeconds}
}

// WithWindow returns the part with the window of a press, a cancel or an extension written in.
func (s Stage) WithWindow(w RunWindow, now time.Time) Stage {
	s.OpensAt, s.StartedAt, s.PlannedOpensAt, s.PlannedClosesAt = w.StartAt, w.StartedAt, w.PlannedStartAt, w.PlannedEndAt
	s.ClosesAt = cloneTime(w.EndAt)
	s.UpdatedAt = now
	return s
}

// Ended says the end of the part has come; a part with no end never does on its own.
func (s Stage) Ended(now time.Time) bool { return s.ClosesAt != nil && !now.Before(*s.ClosesAt) }

// ParticipantParts are the parts as participants know them. An event with one part without a name is an ordinary event:
// nothing about parts is told at all.
func ParticipantParts(stages []Stage) []Stage {
	if len(stages) == 1 && stages[0].Name == "" {
		return nil
	}
	return stages
}

// Pressed says the button has been pressed (T0 may still be ahead).
func (s Stage) Pressed() bool { return s.StartMode == StartByButton && s.StartedAt != nil }

// Countdown says the button was pressed and T0 has not come yet.
func (s Stage) Countdown(now time.Time) bool { return s.Pressed() && now.Before(s.OpensAt) }

// StagePhaseAt is the phase of a set at a moment: a set without a stage is always open.
func StagePhaseAt(stage *Stage, at time.Time) StagePhase {
	if stage == nil {
		return StagePhaseOpen
	}
	return PhaseOf(stage.OpensAt, stage.ClosesAt, stage.StartMode, stage.StartedAt, at)
}

// State is upcoming before opens_at, open until closes_at, closed after.
func (s Stage) State(now time.Time) StageState {
	switch {
	case s.StartMode == StartByButton && s.StartedAt == nil:
		return StageUpcoming
	case now.Before(s.OpensAt):
		return StageUpcoming
	case s.ClosesAt == nil || now.Before(*s.ClosesAt):
		return StageOpen
	default:
		return StageClosed
	}
}

// Opened says the stage is open or closed (it has been opened once).
func (s Stage) Opened(now time.Time) bool { return s.State(now) != StageUpcoming }

// NextChangeAt is the nearest boundary of the stage after now, nil when it has none.
func (s Stage) NextChangeAt(now time.Time) *time.Time {
	switch s.State(now) {
	case StageUpcoming:
		if s.StartMode == StartByButton && s.StartedAt == nil {
			return nil // nobody knows: the organizer presses the button
		}
		at := s.OpensAt
		return &at
	case StageOpen:
		return cloneTime(s.ClosesAt)
	default:
		return nil
	}
}

// micro drops what the database cannot store, so an instant read back compares equal to the one written.
func micro(t time.Time) time.Time { return t.Truncate(time.Microsecond) }

func sameInstant(a, b time.Time) bool { return micro(a).Equal(micro(b)) }

// cleanStageName trims a name; a part may have none.
func cleanStageName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if utf8.RuneCountInString(name) > stageNameMaxLen {
		return "", ErrEventStageInvalid.Err()
	}
	return name, nil
}

// hasEnd says a window is a sane interval: it starts, and its end, when it has one, is after that.
func hasEnd(opensAt time.Time, closesAt *time.Time) bool {
	return !opensAt.IsZero() && (closesAt == nil || opensAt.Before(*closesAt))
}

func microPointer(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := micro(*t)
	return &v
}

// NewStage builds a part without changing its neighbors. A new part starts on the schedule, with the default
// countdown, and its finished tasks stay readable.
func NewStage(eventID uuid.UUID, name string, opensAt time.Time, closesAt *time.Time, now time.Time) (Stage, error) {
	name, err := cleanStageName(name)
	if err != nil {
		return Stage{}, err
	}
	opensAt, closesAt = micro(opensAt), microPointer(closesAt)
	if !hasEnd(opensAt, closesAt) {
		return Stage{}, ErrEventStageInvalid.Err()
	}
	return Stage{ID: uuid.Must(uuid.NewV7()), EventID: eventID, Name: name, OpensAt: opensAt, ClosesAt: closesAt,
		CountdownSeconds: DefaultCountdownSeconds, KeepReadable: true, RatingWeight: DefaultRatingWeight, CreatedAt: now, UpdatedAt: now}, nil
}

// SetRun sets the type, the start mode and the countdown of a part that has not been pressed. The type Attack-Defense is
// valid here (it may be stored); the use case refuses it until the game exists.
func (s *Stage) SetRun(kind StageKind, mode StartMode, countdownSeconds int) error {
	if !kind.Valid() || !mode.Valid() || countdownSeconds < 0 || countdownSeconds > MaxCountdownSeconds {
		return ErrEventStageInvalid.Err()
	}
	s.Kind, s.StartMode, s.CountdownSeconds = kind, mode, countdownSeconds
	return nil
}

func sortedStages(stages []Stage) []Stage {
	out := slices.Clone(stages)
	slices.SortFunc(out, func(a, b Stage) int {
		if c := a.OpensAt.Compare(b.OpensAt); c != 0 {
			return c
		}
		return strings.Compare(a.ID.String(), b.ID.String())
	})
	return out
}

// atPart says which part and which of its fields an error is about, so a form can put it there.
func atPart(failure error, part uuid.UUID, field string) error {
	return err.AddPublicContext(err.AddPublicContext(failure, "partId", part.String()), "field", field)
}

// ValidateStages checks the parts of an event as a whole: names (distinct when given), windows that follow one
// another without overlap, an end on every part but the last, and all of it between publication and closing and inside
// the platform availability.
func ValidateStages(stages []Stage, publishAt time.Time, withdrawAt *time.Time, archiveAt time.Time) error {
	ordered := sortedStages(stages)
	names := make(map[string]struct{}, len(ordered))
	for i, stage := range ordered {
		name, err := cleanStageName(stage.Name)
		if err != nil || !hasEnd(stage.OpensAt, stage.ClosesAt) {
			field := "ClosesAt"
			switch {
			case err != nil:
				field = "Name"
			case stage.OpensAt.IsZero():
				field = "OpensAt"
			}
			return atPart(ErrEventStageInvalid.Err(), stage.ID, field)
		}
		if key := strings.ToLower(name); key != "" {
			if _, duplicate := names[key]; duplicate {
				return atPart(ErrEventStageNameExists.Err(), stage.ID, "Name")
			}
			names[key] = struct{}{}
		}
		if i > 0 {
			if ordered[i-1].ClosesAt == nil {
				return atPart(ErrEventStageEndRequired.Err(), ordered[i-1].ID, "ClosesAt")
			}
			if stage.OpensAt.Before(*ordered[i-1].ClosesAt) {
				return atPart(ErrEventStageOverlap.Err(), stage.ID, "OpensAt")
			}
		}
		// The latest moment the part needs: its end, or its opening while it has none.
		last := stage.OpensAt
		if stage.ClosesAt != nil {
			last = *stage.ClosesAt
		}
		if stage.OpensAt.Before(publishAt) ||
			withdrawAt != nil && (last.After(*withdrawAt) || !stage.OpensAt.Before(*withdrawAt)) ||
			!archiveAt.IsZero() && (last.After(archiveAt) || !stage.OpensAt.Before(archiveAt)) {
			field := "ClosesAt"
			if stage.ClosesAt == nil || stage.OpensAt.Before(publishAt) {
				field = "OpensAt"
			}
			return atPart(ErrEventStageOutsideEvent.Err(), stage.ID, field)
		}
	}
	return nil
}

// WithParts is the lifecycle whose start and end are those of the parts: the start of the first part, the end of the
// last one, or the closing when the last one has no end. The start by the button is the first part's. It mirrors the
// database, which is the only writer of the stored columns. Without parts the lifecycle is returned as it is.
func (l Lifecycle) WithParts(stages []Stage) (Lifecycle, error) {
	if len(stages) == 0 {
		return l, nil
	}
	ordered := sortedStages(stages)
	first, last := ordered[0], ordered[len(ordered)-1]
	next := l
	next.StartAt = first.OpensAt
	next.FinishAt = cloneTime(last.ClosesAt)
	if next.FinishAt == nil {
		next.FinishAt = cloneTime(l.WithdrawAt)
	}
	next.StartMode, next.CountdownSeconds = first.StartMode, first.CountdownSeconds
	next.StartedAt, next.PlannedStartAt, next.PlannedFinishAt = cloneTime(first.StartedAt), cloneTime(first.PlannedOpensAt), nil
	if first.StartedAt != nil {
		if first.ID == last.ID {
			next.PlannedFinishAt = cloneTime(first.PlannedClosesAt)
		} else {
			next.PlannedFinishAt = cloneTime(next.FinishAt)
		}
	}
	return NewLifecycleWithRun(next)
}

// StageCreatePlan contains the new stage, retaining its requested window.
type StageCreatePlan struct {
	Created Stage
}

// PlanCreateStage checks a new stage without changing the event or any other stage.
func PlanCreateStage(existing []Stage, candidate Stage, publishAt time.Time, withdrawAt *time.Time, archiveAt, now time.Time) (StageCreatePlan, error) {
	if !hasEnd(candidate.OpensAt, candidate.ClosesAt) || candidate.ClosesAt != nil && !candidate.ClosesAt.After(now) {
		return StageCreatePlan{}, ErrEventStageInvalid.Err()
	}
	all := append(slices.Clone(existing), candidate)
	if err := ValidateStages(all, publishAt, withdrawAt, archiveAt); err != nil {
		return StageCreatePlan{}, err
	}
	return StageCreatePlan{Created: candidate}, nil
}

// StageEdit is a partial update of a stage.
type StageEdit struct {
	Name     *string
	OpensAt  *time.Time
	ClosesAt *time.Time
	// NoEnd takes the end away (only the last part may be without one).
	NoEnd            bool
	Kind             *StageKind
	StartMode        *StartMode
	CountdownSeconds *int
	KeepReadable     *bool
	// RatingWeight may change in every state of the part.
	RatingWeight *int
	// CloseNow is "Close now" on an open stage: closes_at becomes now.
	CloseNow bool
}

// Apply returns the stage after the edit, by what its state allows:
//   - upcoming: everything; a changed opens_at must be now or in the future;
//   - open: name, keep-readable and closes_at (which stays in the future); opens_at, type and start mode are locked;
//   - closed: name and keep-readable; times, type and start mode are locked for good.
//
// Overlap with the neighbours is checked by ValidateStages on the whole list.
func (s Stage) Apply(edit StageEdit, now time.Time) (Stage, error) {
	next := s
	next.UpdatedAt = now
	if edit.RatingWeight != nil {
		if *edit.RatingWeight < 0 || *edit.RatingWeight > MaxRatingWeight {
			return Stage{}, atPart(ErrEventStageRatingWeight.Err(), s.ID, "RatingWeight")
		}
		next.RatingWeight = *edit.RatingWeight
	}
	if edit.Name != nil {
		name, nameErr := cleanStageName(*edit.Name)
		if nameErr != nil {
			return Stage{}, atPart(nameErr, s.ID, "Name")
		}
		next.Name = name
	}
	opensAt, closesAt := s.OpensAt, s.ClosesAt
	if edit.OpensAt != nil {
		opensAt = micro(*edit.OpensAt)
	}
	switch {
	case edit.NoEnd:
		closesAt = nil
	case edit.ClosesAt != nil:
		closesAt = microPointer(edit.ClosesAt)
	}
	state := s.State(now)
	changesOpens := !sameInstant(opensAt, s.OpensAt)
	changesCloses := (closesAt == nil) != (s.ClosesAt == nil) || closesAt != nil && !sameInstant(*closesAt, *s.ClosesAt)
	changesRun := (edit.Kind != nil && *edit.Kind != s.Kind) || (edit.StartMode != nil && *edit.StartMode != s.StartMode) ||
		(edit.CountdownSeconds != nil && *edit.CountdownSeconds != s.CountdownSeconds)
	if changesRun && state == StageClosed {
		return Stage{}, atPart(ErrEventStageClosedLocked.Err(), s.ID, "StartMode")
	}
	if changesRun && (state != StageUpcoming || s.StartedAt != nil) {
		return Stage{}, atPart(ErrEventStageOpenedLocked.Err(), s.ID, "StartMode")
	}
	boundary := "ClosesAt"
	if changesOpens {
		boundary = "OpensAt"
	}
	switch state {
	case StageClosed:
		if changesOpens || changesCloses || edit.CloseNow {
			return Stage{}, atPart(ErrEventStageClosedLocked.Err(), s.ID, boundary)
		}
		return next, nil
	case StageOpen:
		if changesOpens {
			return Stage{}, atPart(ErrEventStageOpenedLocked.Err(), s.ID, "OpensAt")
		}
		switch {
		case edit.CloseNow:
			at := micro(now)
			next.ClosesAt, next.ClosedEarlyFrom = &at, cloneTime(s.ClosesAt)
		case changesCloses:
			if closesAt != nil && !closesAt.After(micro(now)) {
				return Stage{}, atPart(ErrEventStageInvalid.Err(), s.ID, boundary)
			}
			next.ClosesAt = closesAt
		}
	default:
		if edit.CloseNow {
			return Stage{}, ErrEventStageNotOpen.Err()
		}
		if changesOpens {
			if opensAt.Before(micro(now)) {
				return Stage{}, atPart(ErrEventStageInvalid.Err(), s.ID, boundary)
			}
			next.OpensAt = opensAt
		}
		if changesCloses {
			next.ClosesAt = closesAt
		}
	}
	if changesRun {
		kind, mode, countdown := s.Kind, s.StartMode, s.CountdownSeconds
		if edit.Kind != nil {
			kind = *edit.Kind
		}
		if edit.StartMode != nil {
			mode = *edit.StartMode
		}
		if edit.CountdownSeconds != nil {
			countdown = *edit.CountdownSeconds
		}
		if err := next.SetRun(kind, mode, countdown); err != nil {
			return Stage{}, err
		}
	}
	if edit.KeepReadable != nil {
		next.KeepReadable = *edit.KeepReadable
	}
	if !hasEnd(next.OpensAt, next.ClosesAt) {
		return Stage{}, atPart(ErrEventStageInvalid.Err(), s.ID, boundary)
	}
	return next, nil
}

// CheckStageDelete: a part that has opened is history, one that still holds sets cannot go, and an event always has
// a part. A part for chosen teams cannot become the only one: an event with one part is open to everybody, and nothing
// opens to everybody without the organizer saying so.
func CheckStageDelete(stage Stage, stages []Stage, sets int, now time.Time) error {
	if len(stages) <= 1 {
		return ErrEventStageLast.Err()
	}
	if stage.Opened(now) || sets > 0 {
		return ErrEventStageNotDeletable.Err()
	}
	if len(stages) == 2 {
		for _, other := range stages {
			if other.ID != stage.ID && other.ParticipantsMode == ParticipantsChosen {
				return ErrEventStageChosenTeamsSingle.Err()
			}
		}
	}
	return nil
}

// CheckSetMove is the rule for moving an exercise set between stages (nil is "Whole event"): nothing leaves a stage
// that has opened, and a closed stage accepts nothing new. Before a stage opens everything is free.
func CheckSetMove(from, to *Stage, now time.Time) error {
	if from != nil && from.Opened(now) {
		return ErrEventStageOpenedLocked.Err()
	}
	if to != nil && to.State(now) == StageClosed {
		return ErrEventStageClosedLocked.Err()
	}
	return nil
}

// CheckSetChange is the rule for changing the tasks of a set of a stage: a task cannot be removed once the stage
// has opened and cannot be added once it has closed.
func CheckSetChange(stage *Stage, adds, removes bool, now time.Time) error {
	if stage == nil {
		return nil
	}
	if removes && stage.Opened(now) {
		return ErrEventStageOpenedLocked.Err()
	}
	if adds && stage.State(now) == StageClosed {
		return ErrEventStageClosedLocked.Err()
	}
	return nil
}

func (s *Stage) SetLabRetentionMinutes(minutes *int32, now time.Time) error {
	if minutes != nil && (*minutes < 0 || *minutes > 10080) {
		return ErrEventStageInvalid.Err()
	}
	if minutes == nil {
		s.LabRetentionMinutes = nil
	} else {
		n := *minutes
		s.LabRetentionMinutes = &n
	}
	s.UpdatedAt = now
	return nil
}
