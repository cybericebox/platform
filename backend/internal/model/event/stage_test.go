package eventModel_test

import (
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

var (
	stT0      = time.Date(2026, 10, 10, 9, 0, 0, 0, time.UTC)
	stEventID = uuid.Must(uuid.NewV7())
)

func at(h int) time.Time { return stT0.Add(time.Duration(h) * time.Hour) }

func stage(name string, open, close int) eventModel.Stage {
	s, err := eventModel.NewStage(stEventID, name, at(open), partEnd(at(close)), stT0)
	if err != nil {
		panic(err)
	}
	return s
}

func stageFinish() *time.Time { v := at(20); return &v }

func is(err error, want error) bool { return errors.Is(err, want) }

func TestPhaseOfAtEachBoundary(t *testing.T) {
	opens, closes := at(2), at(4)
	started := at(0)
	cases := []struct {
		name    string
		mode    eventModel.StartMode
		started *time.Time
		now     time.Time
		want    eventModel.StagePhase
	}{
		{"before opens", eventModel.StartBySchedule, nil, opens.Add(-time.Nanosecond), eventModel.StagePhaseUpcoming},
		{"at opens", eventModel.StartBySchedule, nil, opens, eventModel.StagePhaseOpen},
		{"inside", eventModel.StartBySchedule, nil, at(3), eventModel.StagePhaseOpen},
		{"just before closes", eventModel.StartBySchedule, nil, closes.Add(-time.Nanosecond), eventModel.StagePhaseOpen},
		{"at closes", eventModel.StartBySchedule, nil, closes, eventModel.StagePhaseClosed},
		{"long after", eventModel.StartBySchedule, nil, at(40), eventModel.StagePhaseClosed},
		{"button not pressed, inside the plan", eventModel.StartByButton, nil, at(3), eventModel.StagePhaseUpcoming},
		{"button pressed, before T0", eventModel.StartByButton, &started, opens.Add(-time.Nanosecond), eventModel.StagePhaseUpcoming},
		{"button pressed, at T0", eventModel.StartByButton, &started, opens, eventModel.StagePhaseOpen},
		{"button pressed, at the end", eventModel.StartByButton, &started, closes, eventModel.StagePhaseClosed},
	}
	for _, c := range cases {
		if got := eventModel.PhaseOf(opens, &closes, c.mode, c.started, c.now); got != c.want {
			t.Errorf("%s: phase = %d, want %d", c.name, got, c.want)
		}
	}
	if eventModel.StagePhaseAt(nil, at(1)) != eventModel.StagePhaseOpen {
		t.Fatal("a set without a stage is always open")
	}
	if !eventModel.StagePhaseOpen.Reachable() || eventModel.StagePhaseClosed.Reachable() || eventModel.StagePhaseUpcoming.Reachable() {
		t.Fatal("only the open phase is reachable")
	}
	if !eventModel.StagePhaseOpen.Rated() || eventModel.StagePhaseClosed.Rated() {
		t.Fatal("only the open phase is rated")
	}
}

func TestStageState(t *testing.T) {
	s := stage("A", 2, 4)
	for now, want := range map[time.Time]eventModel.StageState{at(1): eventModel.StageUpcoming, at(2): eventModel.StageOpen, at(3): eventModel.StageOpen, at(4): eventModel.StageClosed} {
		if got := s.State(now); got != want {
			t.Errorf("State(%v) = %s, want %s", now, got, want)
		}
	}
	if next := s.NextChangeAt(at(1)); next == nil || !next.Equal(at(2)) {
		t.Fatalf("upcoming next change = %v", next)
	}
	if next := s.NextChangeAt(at(3)); next == nil || !next.Equal(at(4)) {
		t.Fatalf("open next change = %v", next)
	}
	if s.NextChangeAt(at(5)) != nil {
		t.Fatal("a closed stage has no next change")
	}
}

func TestValidateStagesOverlapAdjacentAndWindow(t *testing.T) {
	finish := at(10)
	a, b := stage("A", 0, 4), stage("B", 4, 10) // adjacent
	if err := eventModel.ValidateStages([]eventModel.Stage{b, a}, at(0), &finish, time.Time{}); err != nil {
		t.Fatalf("adjacent stages refused: %v", err)
	}
	overlap := stage("B", 3, 10)
	if err := eventModel.ValidateStages([]eventModel.Stage{a, overlap}, at(0), &finish, time.Time{}); !is(err, eventModel.ErrEventStageOverlap.Err()) {
		t.Fatalf("overlap: %v", err)
	}
	gap := stage("B", 6, 10) // a break is fine
	if err := eventModel.ValidateStages([]eventModel.Stage{a, gap}, at(0), &finish, time.Time{}); err != nil {
		t.Fatalf("a break refused: %v", err)
	}
	outside := stage("B", 6, 11)
	if err := eventModel.ValidateStages([]eventModel.Stage{a, outside}, at(0), &finish, time.Time{}); !is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("stage past the finish: %v", err)
	}
	if err := eventModel.ValidateStages([]eventModel.Stage{a, stage("b", 5, 10), stage("B ", 5, 10)}, at(0), &finish, time.Time{}); err == nil {
		t.Fatal("duplicate names accepted")
	}
	if err := eventModel.ValidateStages([]eventModel.Stage{a}, at(0), nil, time.Time{}); err != nil {
		t.Fatalf("a finish is optional: %v", err)
	}
	early := stage("A", 1, 10)
	if err := eventModel.ValidateStages([]eventModel.Stage{early}, at(0), &finish, time.Time{}); err != nil {
		t.Fatalf("the first stage may open after the event: %v", err)
	}
	short := stage("A", 0, 9)
	if err := eventModel.ValidateStages([]eventModel.Stage{short}, at(0), &finish, time.Time{}); err != nil {
		t.Fatalf("the last stage may close before the event: %v", err)
	}
	// a last stage already closed early keeps its time
	if err := eventModel.ValidateStages([]eventModel.Stage{short}, at(0), &finish, time.Time{}); err != nil {
		t.Fatalf("a last stage closed early: %v", err)
	}
}

func TestPlanCreateStageKeepsEveryExplicitWindowWithoutChangingNeighbors(t *testing.T) {
	finish, now := at(10), at(-1)
	candidate, _ := eventModel.NewStage(stEventID, "One", at(5), partEnd(at(6)), now)
	plan, err := eventModel.PlanCreateStage(nil, candidate, at(0), &finish, time.Time{}, now)
	if err != nil || !plan.Created.OpensAt.Equal(at(5)) || !plan.Created.ClosesAt.Equal(at(6)) {
		t.Fatalf("first explicit window: %+v err=%v", plan, err)
	}
	for _, times := range [][2]int{{7, 8}, {1, 2}, {3, 4}} {
		next, _ := eventModel.NewStage(stEventID, "Next", at(times[0]), partEnd(at(times[1])), now)
		got, err := eventModel.PlanCreateStage([]eventModel.Stage{plan.Created}, next, at(0), nil, time.Time{}, now)
		if err != nil || !got.Created.OpensAt.Equal(next.OpensAt) || !got.Created.ClosesAt.Equal(*next.ClosesAt) {
			t.Fatalf("independent stage: %+v err=%v", got, err)
		}
	}
	clash, _ := eventModel.NewStage(stEventID, "Clash", at(4), partEnd(at(7)), now)
	if _, err := eventModel.PlanCreateStage([]eventModel.Stage{plan.Created}, clash, at(0), &finish, time.Time{}, now); !is(err, eventModel.ErrEventStageOverlap.Err()) {
		t.Fatalf("overlap must be refused, never repaired by trimming: %v", err)
	}
}

// the edit matrix: what each state of a stage allows
func TestStageApplyMatrix(t *testing.T) {
	str := func(v string) *string { return &v }
	tm := func(h int) *time.Time { v := at(h); return &v }
	yes := func(v bool) *bool { return &v }
	mid := func(open, close int) eventModel.Stage { return stage("Mid", open, close) }

	t.Run("upcoming allows everything", func(t *testing.T) {
		s := mid(5, 8)
		got, err := s.Apply(eventModel.StageEdit{Name: str("New"), OpensAt: tm(6), ClosesAt: tm(9), KeepReadable: yes(false)}, at(1))
		if err != nil || got.Name != "New" || !got.OpensAt.Equal(at(6)) || !got.ClosesAt.Equal(at(9)) || got.KeepReadable {
			t.Fatalf("got %+v err=%v", got, err)
		}
	})
	t.Run("upcoming opening cannot be silently backdated", func(t *testing.T) {
		s := mid(5, 8)
		got, err := s.Apply(eventModel.StageEdit{OpensAt: tm(0)}, at(2))
		if !is(err, eventModel.ErrEventStageInvalid.Err()) {
			t.Fatalf("past opening must be refused: %+v err=%v", got, err)
		}
		got, err = s.Apply(eventModel.StageEdit{OpensAt: tm(2)}, at(2))
		if err != nil || !got.OpensAt.Equal(at(2)) {
			t.Fatalf("explicit now must be allowed: %+v err=%v", got, err)
		}
	})
	t.Run("upcoming cannot be closed now", func(t *testing.T) {
		if _, err := mid(5, 8).Apply(eventModel.StageEdit{CloseNow: true}, at(1)); !is(err, eventModel.ErrEventStageNotOpen.Err()) {
			t.Fatalf("err=%v", err)
		}
	})
	t.Run("first and last stage dates remain independent", func(t *testing.T) {
		first := stage("F", 0, 5)
		if got, err := first.Apply(eventModel.StageEdit{OpensAt: tm(1)}, at(-1)); err != nil || !got.OpensAt.Equal(at(1)) {
			t.Fatalf("first opens_at: %v", err)
		}
		last := stage("L", 15, 20)
		if got, err := last.Apply(eventModel.StageEdit{ClosesAt: tm(19)}, at(1)); err != nil || !got.ClosesAt.Equal(at(19)) {
			t.Fatalf("last closes_at: %v", err)
		}
	})
	t.Run("open: opens_at locked, rest editable", func(t *testing.T) {
		s := mid(5, 8)
		now := at(6)
		if _, err := s.Apply(eventModel.StageEdit{OpensAt: tm(4)}, now); !is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
			t.Fatalf("opens_at: %v", err)
		}
		got, err := s.Apply(eventModel.StageEdit{Name: str("X"), ClosesAt: tm(9), KeepReadable: yes(false)}, now)
		if err != nil || got.Name != "X" || !got.ClosesAt.Equal(at(9)) || got.KeepReadable {
			t.Fatalf("got %+v err=%v", got, err)
		}
		if _, err = s.Apply(eventModel.StageEdit{ClosesAt: tm(6)}, now); !is(err, eventModel.ErrEventStageInvalid.Err()) {
			t.Fatalf("closes_at must stay in the future: %v", err)
		}
	})
	t.Run("open: close now", func(t *testing.T) {
		s := mid(5, 8)
		got, err := s.Apply(eventModel.StageEdit{CloseNow: true}, at(6))
		// The planned end stays for time-decay scoring.
		if err != nil || !got.ClosesAt.Equal(at(6)) || got.State(at(6)) != eventModel.StageClosed || got.ClosedEarlyFrom == nil || !got.ClosedEarlyFrom.Equal(at(8)) {
			t.Fatalf("got %+v err=%v", got, err)
		}
	})
	t.Run("closed: only the name", func(t *testing.T) {
		button := eventModel.StartByButton
		s := mid(5, 8)
		now := at(9)
		got, err := s.Apply(eventModel.StageEdit{Name: str("Renamed")}, now)
		if err != nil || got.Name != "Renamed" {
			t.Fatalf("name: %+v err=%v", got, err)
		}
		for name, edit := range map[string]eventModel.StageEdit{
			"opens_at": {OpensAt: tm(4)}, "closes_at": {ClosesAt: tm(12)}, "start mode": {StartMode: &button}, "close now": {CloseNow: true},
		} {
			if _, err = s.Apply(edit, now); !is(err, eventModel.ErrEventStageClosedLocked.Err()) {
				t.Errorf("%s of a closed stage: %v", name, err)
			}
		}
		// an unchanged value is not a change
		if _, err = s.Apply(eventModel.StageEdit{OpensAt: tm(5), KeepReadable: yes(true)}, now); err != nil {
			t.Errorf("unchanged values refused: %v", err)
		}
	})
}

func TestSetMoveAndChangeRulesPerStageState(t *testing.T) {
	upcoming, open, closed := stage("U", 8, 9), stage("O", 2, 6), stage("C", 0, 1)
	now := at(3)
	// moving into stages
	if err := eventModel.CheckSetMove(nil, &upcoming, now); err != nil {
		t.Fatalf("into upcoming: %v", err)
	}
	if err := eventModel.CheckSetMove(nil, &open, now); err != nil {
		t.Fatalf("add a set to an open stage must be allowed: %v", err)
	}
	if err := eventModel.CheckSetMove(nil, &closed, now); !is(err, eventModel.ErrEventStageClosedLocked.Err()) {
		t.Fatalf("a closed stage accepts nothing: %v", err)
	}
	// moving out
	if err := eventModel.CheckSetMove(&upcoming, nil, now); err != nil {
		t.Fatalf("out of upcoming: %v", err)
	}
	other := stage("U2", 10, 11)
	if err := eventModel.CheckSetMove(&upcoming, &other, now); err != nil {
		t.Fatalf("between upcoming stages: %v", err)
	}
	if err := eventModel.CheckSetMove(&open, nil, now); !is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("out of an open stage: %v", err)
	}
	if err := eventModel.CheckSetMove(&open, &upcoming, now); !is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("open -> anywhere: %v", err)
	}
	if err := eventModel.CheckSetMove(&closed, nil, now); !is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("out of a closed stage: %v", err)
	}
	// tasks of a set
	if err := eventModel.CheckSetChange(&open, true, false, now); err != nil {
		t.Fatalf("add a task to an open stage: %v", err)
	}
	if err := eventModel.CheckSetChange(&open, false, true, now); !is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("remove a task from an opened stage's set: %v", err)
	}
	if err := eventModel.CheckSetChange(&closed, true, false, now); !is(err, eventModel.ErrEventStageClosedLocked.Err()) {
		t.Fatalf("add a task to a closed stage: %v", err)
	}
	if err := eventModel.CheckSetChange(&upcoming, true, true, now); err != nil {
		t.Fatalf("an upcoming stage is free: %v", err)
	}
	if err := eventModel.CheckSetChange(nil, true, true, now); err != nil {
		t.Fatalf("no stage: %v", err)
	}
}

func TestStageDeleteRequiresUpcomingAndEmpty(t *testing.T) {
	now := at(1)
	del := func(s eventModel.Stage, sets int) error {
		return eventModel.CheckStageDelete(s, []eventModel.Stage{s, stage("Other", 7, 8)}, sets, now)
	}
	if err := del(stage("U", 5, 6), 0); err != nil {
		t.Fatalf("empty upcoming: %v", err)
	}
	if err := del(stage("U", 5, 6), 1); !is(err, eventModel.ErrEventStageNotDeletable.Err()) {
		t.Fatalf("with sets: %v", err)
	}
	if err := del(stage("O", 0, 6), 0); !is(err, eventModel.ErrEventStageNotDeletable.Err()) {
		t.Fatalf("an opened stage is never deletable: %v", err)
	}
}

func TestAnEventAlwaysHasAPartOpenToEverybodyWhenAlone(t *testing.T) {
	only, chosen := stage("U", 5, 6), stage("F", 7, 8)
	if err := eventModel.CheckStageDelete(only, []eventModel.Stage{only}, 0, at(1)); !is(err, eventModel.ErrEventStageLast.Err()) {
		t.Fatalf("the only part: %v", err)
	}
	chosen.ParticipantsMode = eventModel.ParticipantsChosen
	if err := eventModel.CheckStageDelete(only, []eventModel.Stage{only, chosen}, 0, at(1)); !is(err, eventModel.ErrEventStageChosenTeamsSingle.Err()) {
		t.Fatalf("a part for chosen teams would stay alone: %v", err)
	}
}

func TestParticipantPartsHideTheOnlyUnnamedPart(t *testing.T) {
	if got := eventModel.ParticipantParts([]eventModel.Stage{stage("", 1, 2)}); len(got) != 0 {
		t.Fatalf("one part without a name is told: %+v", got)
	}
	for _, parts := range [][]eventModel.Stage{{stage("Final", 1, 2)}, {stage("", 1, 2), stage("", 3, 4)}} {
		if got := eventModel.ParticipantParts(parts); len(got) != len(parts) {
			t.Fatalf("parts withheld: %+v", got)
		}
	}
}

func TestNewStageRequiresAStartAndAPositiveWindow(t *testing.T) {
	for _, bounds := range [][2]time.Time{{{}, at(2)}, {at(2), at(2)}, {at(3), at(2)}} {
		if _, err := eventModel.NewStage(stEventID, "Stage", bounds[0], partEnd(bounds[1]), at(0)); !is(err, eventModel.ErrEventStageInvalid.Err()) {
			t.Fatalf("invalid bounds %v accepted: %v", bounds, err)
		}
	}
	got, err := eventModel.NewStage(stEventID, "  ", at(1), nil, at(0))
	if err != nil || got.Name != "" || got.ClosesAt != nil || got.State(at(40)) != eventModel.StageOpen || got.NextChangeAt(at(2)) != nil {
		t.Fatalf("a part without a name and an end: %+v err=%v", got, err)
	}
}

func TestOnlyTheLastPartMayHaveNoEnd(t *testing.T) {
	open, err := eventModel.NewStage(stEventID, "", at(5), nil, stT0)
	if err != nil {
		t.Fatal(err)
	}
	first := stage("", 1, 4)
	if err = eventModel.ValidateStages([]eventModel.Stage{open, first}, at(0), nil, time.Time{}); err != nil {
		t.Fatalf("an open last part and unnamed parts: %v", err)
	}
	if err = eventModel.ValidateStages([]eventModel.Stage{open, stage("", 7, 8)}, at(0), nil, time.Time{}); !is(err, eventModel.ErrEventStageEndRequired.Err()) {
		t.Fatalf("a part after the open one: %v", err)
	}
	closing := at(5)
	if err = eventModel.ValidateStages([]eventModel.Stage{open}, at(0), &closing, time.Time{}); !is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("an open part that begins at closing: %v", err)
	}
}

func TestLifecycleStartsAndEndsWithItsParts(t *testing.T) {
	closing := at(30)
	l := eventModel.Lifecycle{PublishAt: at(0), JoinPolicy: eventModel.JoinPolicyRolling, WithdrawAt: &closing}
	first, last := stage("", 2, 4), stage("", 6, 9)
	got, err := l.WithParts([]eventModel.Stage{last, first})
	if err != nil || !got.StartAt.Equal(at(2)) || got.FinishAt == nil || !got.FinishAt.Equal(at(9)) {
		t.Fatalf("window = %v..%v err=%v", got.StartAt, got.FinishAt, err)
	}
	last.ClosesAt = nil
	if got, err = l.WithParts([]eventModel.Stage{first, last}); err != nil || !got.FinishAt.Equal(closing) {
		t.Fatalf("an open last part ends at closing: %v err=%v", got.FinishAt, err)
	}
	l.WithdrawAt = nil
	if got, err = l.WithParts([]eventModel.Stage{first, last}); err != nil || got.FinishAt != nil {
		t.Fatalf("never closes: %v err=%v", got.FinishAt, err)
	}
}

func TestStagePlatformAvailabilityBound(t *testing.T) {
	archive := at(10)
	inside, beyond := stage("Inside", 2, 10), stage("Beyond", 2, 11)
	if err := eventModel.ValidateStages([]eventModel.Stage{inside}, at(0), nil, archive); err != nil {
		t.Fatalf("half-open stage may close exactly at archive: %v", err)
	}
	if err := eventModel.ValidateStages([]eventModel.Stage{beyond}, at(0), nil, archive); !is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("custom closing after archive must fail: %v", err)
	}
	if err := eventModel.ValidateStages([]eventModel.Stage{beyond}, at(0), nil, time.Time{}); err != nil {
		t.Fatalf("without either closing or archive a part remains valid: %v", err)
	}
}
