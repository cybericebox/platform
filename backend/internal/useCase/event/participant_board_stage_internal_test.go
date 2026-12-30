package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

var boardT0 = time.Date(2026, 10, 10, 9, 0, 0, 0, time.UTC)

func boardAt(h float64) time.Time { return boardT0.Add(time.Duration(h * float64(time.Hour))) }

func boardStage(name string, open, close float64) eventModel.Stage {
	return eventModel.Stage{ID: uuid.Must(uuid.NewV7()), Name: name, OpensAt: boardAt(open), ClosesAt: partEnd(boardAt(close))}
}

func TestBuildOwnBoard_StageContext(t *testing.T) {
	one, two, three := boardStage("One", 0, 3), boardStage("Two", 4, 7), boardStage("Three", 8, 10)
	stages := []eventModel.Stage{one, two, three}
	before := eventConfigModel.CountdownSettings{ShowStart: true, ShowFinish: true, FinishMinutes: 30, FinishMode: eventConfigModel.FinishBeforeEnd}
	fromStart := before
	fromStart.FinishMode = eventConfigModel.FinishFromStart

	t.Run("no stages: nothing staged", func(t *testing.T) {
		v := buildOwnBoard(nil, nil, before, boardAt(1), nil)
		if v.CurrentStage != nil || v.NextOpensAt != nil || v.NextChangeAt != nil || len(v.Stages) != 0 || !v.ServerNow.Equal(boardAt(1)) {
			t.Fatalf("%+v", v)
		}
	})
	t.Run("before the first stage: no stage timers, upcoming stages never listed", func(t *testing.T) {
		v := buildOwnBoard(nil, stages, before, boardAt(-1), nil)
		if v.CurrentStage != nil || v.NextOpensAt != nil || len(v.Stages) != 0 {
			t.Fatalf("%+v", v)
		}
		if v.NextChangeAt == nil || !v.NextChangeAt.Equal(boardAt(0)) {
			t.Fatalf("next change = %v", v.NextChangeAt)
		}
	})
	t.Run("an open stage: only opened stages are listed, countdown per mode", func(t *testing.T) {
		v := buildOwnBoard(nil, stages, before, boardAt(1), nil)
		if v.CurrentStage == nil || v.CurrentStage.ID != one.ID || v.CurrentStage.Last || len(v.Stages) != 1 || v.Stages[0].State != eventModel.StageOpen {
			t.Fatalf("%+v", v)
		}
		if v.CurrentStage.EndsAt != nil {
			t.Fatal("before_end: the stage countdown is hidden until the last FinishMinutes")
		}
		if v.NextChangeAt == nil || !v.NextChangeAt.Equal(boardAt(3)) {
			t.Fatalf("next change = %v", v.NextChangeAt)
		}
		v = buildOwnBoard(nil, stages, before, boardAt(2.6), nil)
		if v.CurrentStage.EndsAt == nil || !v.CurrentStage.EndsAt.Equal(boardAt(3)) {
			t.Fatalf("during the last 30 minutes the countdown shows: %+v", v.CurrentStage)
		}
		v = buildOwnBoard(nil, stages, fromStart, boardAt(1), nil)
		if v.CurrentStage.EndsAt == nil {
			t.Fatal("from_start: the countdown is visible from the beginning of the stage")
		}
		off := fromStart
		off.ShowFinish = false
		if v = buildOwnBoard(nil, stages, off, boardAt(2.9), nil); v.CurrentStage.EndsAt != nil {
			t.Fatal("ShowFinish off switches the countdown off")
		}
	})
	t.Run("a break: the countdown to the next stage, closed stage listed", func(t *testing.T) {
		v := buildOwnBoard(nil, stages, before, boardAt(3.5), nil)
		if v.CurrentStage != nil || v.NextOpensAt == nil || !v.NextOpensAt.Equal(boardAt(4)) || !v.NextPartPending {
			t.Fatalf("%+v", v)
		}
		if len(v.Stages) != 1 || v.Stages[0].State != eventModel.StageClosed {
			t.Fatalf("stages = %+v", v.Stages)
		}
		if v.NextChangeAt == nil || !v.NextChangeAt.Equal(boardAt(4)) {
			t.Fatalf("next change = %v", v.NextChangeAt)
		}
	})
	t.Run("the last stage has its own closing countdown", func(t *testing.T) {
		v := buildOwnBoard(nil, stages, fromStart, boardAt(9), nil)
		if v.CurrentStage == nil || !v.CurrentStage.Last || v.CurrentStage.EndsAt == nil || !v.CurrentStage.EndsAt.Equal(boardAt(10)) || v.NextOpensAt != nil || len(v.Stages) != 3 {
			t.Fatalf("%+v", v)
		}
	})
	t.Run("after every stage: no current stage and no break", func(t *testing.T) {
		v := buildOwnBoard(nil, stages, before, boardAt(11), nil)
		if v.CurrentStage != nil || v.NextOpensAt != nil || v.NextChangeAt != nil {
			t.Fatalf("%+v", v)
		}
	})
}

// Between the press of a part and T0 the board carries the moment and nothing else: no stage, no name, no task.
func TestBuildOwnBoard_CountdownLeaksNothing(t *testing.T) {
	t0 := boardAt(5)
	pressed := boardAt(4.99)
	stage := boardStage("Secret finals", 5, 8)
	stage.StartMode, stage.StartedAt = eventModel.StartByButton, &pressed
	v := buildOwnBoard(nil, []eventModel.Stage{stage}, eventConfigModel.CountdownSettings{}, boardAt(4.995), nil)
	if v.Countdown == nil || !v.Countdown.StartsAt.Equal(t0) {
		t.Fatalf("countdown: %+v", v.Countdown)
	}
	if v.CurrentStage != nil || len(v.Stages) != 0 || len(v.Challenges) != 0 || v.NextOpensAt != nil || v.Waiting {
		t.Fatalf("nothing else is sent before T0: %+v", v)
	}
}

// A part started by the button that nobody pressed is no promise: no countdown, no next-opens moment.
func TestBuildOwnBoard_UnpressedButtonPartPromisesNothing(t *testing.T) {
	first := boardStage("One", 0, 3)
	later := boardStage("Two", 5, 8)
	later.StartMode = eventModel.StartByButton
	v := buildOwnBoard(nil, []eventModel.Stage{first, later}, eventConfigModel.CountdownSettings{}, boardAt(4), nil)
	if v.Countdown != nil || v.NextOpensAt != nil || v.NextChangeAt != nil {
		t.Fatalf("an unpressed part must not show its plan: %+v", v)
	}
}

// A team that is not in the open part waits: it is told so, and sees nothing of the part.
func TestBuildOwnBoard_ExcludedTeamWaits(t *testing.T) {
	stage := boardStage("Finals", 0, 3)
	v := buildOwnBoard(nil, []eventModel.Stage{stage}, eventConfigModel.CountdownSettings{}, boardAt(1), map[uuid.UUID]bool{stage.ID: true})
	if !v.Waiting || v.CurrentStage != nil || len(v.Stages) != 0 {
		t.Fatalf("%+v", v)
	}
}
