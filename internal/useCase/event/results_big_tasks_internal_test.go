package event

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/eventChallengeRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
	eventExerciseModel "github.com/cybericebox/backend/internal/model/eventExercise"
)

type bigTaskQueries struct {
	eventChallengeRepo.Queries
	rows []postgres.ListEventBigTaskQuestionsRow
}

func (q bigTaskQueries) ListEventBigTaskQuestions(context.Context, uuid.UUID) ([]postgres.ListEventBigTaskQuestionsRow, error) {
	return q.rows, nil
}

// Two big tasks: A has questions a1, a2; B has b1.
type bigTaskFixture struct {
	u            *EventUseCase
	a1, a2, b1   uuid.UUID
	taskA, taskB uuid.UUID
	team1, team2 uuid.UUID
	view         ResultsSnapshotView
	base         time.Time
}

func newBigTaskFixture() bigTaskFixture {
	f := bigTaskFixture{base: time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC)}
	for _, id := range []*uuid.UUID{&f.a1, &f.a2, &f.b1, &f.taskA, &f.taskB, &f.team1, &f.team2} {
		*id = uuid.Must(uuid.NewV7())
	}
	f.u = &EventUseCase{eventChallenges: eventChallengeRepo.New(bigTaskQueries{rows: []postgres.ListEventBigTaskQuestionsRow{
		f.row(f.taskA, "A", 1, f.a1), f.row(f.taskA, "A", 1, f.a2), f.row(f.taskB, "B", 2, f.b1),
	}})}
	f.view = ResultsSnapshotView{Scoreboard: []ScoreboardEntryView{{Rank: 1, TeamID: f.team1}, {Rank: 2, TeamID: f.team2}}}
	return f
}

// row is a question of a big task that is open with its part, at the database clock `at`.
func (f bigTaskFixture) row(task uuid.UUID, name string, order int32, challenge uuid.UUID) postgres.ListEventBigTaskQuestionsRow {
	return postgres.ListEventBigTaskQuestionsRow{EventExerciseID: task, Name: name, SortOrder: order, EventChallengeID: challenge, StagePhase: int16(eventModel.StagePhaseOpen), At: f.base}
}

func (f bigTaskFixture) solve(team, challenge uuid.UUID, minutes int) EventScoreTimelineEntryView {
	return EventScoreTimelineEntryView{EventTeamID: team, EventChallengeID: challenge, SolvedAt: f.base.Add(time.Duration(minutes) * time.Minute)}
}

func TestBigTaskProgressCountsSolvedQuestionsPerTask(t *testing.T) {
	f := newBigTaskFixture()
	timeline := []EventScoreTimelineEntryView{f.solve(f.team1, f.a1, 1), f.solve(f.team1, f.a2, 5), f.solve(f.team2, f.a1, 2), f.solve(f.team2, f.b1, 3), f.solve(f.team2, uuid.Must(uuid.NewV7()), 4)}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, timeline, everything, nil, eventModel.LifecycleStarted)
	if len(f.view.BigTasks) != 2 || f.view.BigTasks[0].Name != "A" || f.view.BigTasks[0].Total != 2 || f.view.BigTasks[1].Total != 1 {
		t.Fatalf("tasks = %+v", f.view.BigTasks)
	}
	if got := f.view.Scoreboard[0].TaskDone; len(got) != 2 || got[0] != 2 || got[1] != 0 {
		t.Fatalf("team 1 = %v", got)
	}
	if got := f.view.Scoreboard[1].TaskDone; len(got) != 2 || got[0] != 1 || got[1] != 1 {
		t.Fatalf("team 2 (a question of no big task is not counted) = %v", got)
	}
	if first := f.view.BigTasks[0].FirstTeamID; first == nil || *first != f.team1 {
		t.Fatalf("team 1 finished A first: %v", first)
	}
	if first := f.view.BigTasks[1].FirstTeamID; first == nil || *first != f.team2 {
		t.Fatalf("team 2 finished B first: %v", first)
	}
}

// Partial credit and a hint penalty are not a solved question of a big task.
func TestBigTaskProgressCountsSolvesOnly(t *testing.T) {
	f := newBigTaskFixture()
	partial, penalty := f.solve(f.team1, f.a2, 5), f.solve(f.team2, f.b1, 6)
	partial.Partial, partial.Points, penalty.Points = true, 50, -10
	timeline := []EventScoreTimelineEntryView{f.solve(f.team1, f.a1, 1), partial, penalty}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, timeline, everything, nil, eventModel.LifecycleStarted)
	if got := f.view.Scoreboard[0].TaskDone; len(got) != 2 || got[0] != 1 || got[1] != 0 {
		t.Fatalf("team 1 = %v", got)
	}
	if got := f.view.Scoreboard[1].TaskDone; len(got) == 2 && got[1] != 0 {
		t.Fatalf("team 2 = %v", got)
	}
	if f.view.BigTasks[0].FirstTeamID != nil || f.view.BigTasks[1].FirstTeamID != nil {
		t.Fatalf("nobody finished a task: %+v", f.view.BigTasks)
	}
}

func TestBigTaskProgressFirstFinisherIsTheEarliestLastSolve(t *testing.T) {
	f := newBigTaskFixture()
	// Team 2 solves a1 first but finishes A later than team 1.
	timeline := []EventScoreTimelineEntryView{f.solve(f.team2, f.a1, 1), f.solve(f.team1, f.a1, 2), f.solve(f.team1, f.a2, 3), f.solve(f.team2, f.a2, 9)}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, timeline, everything, nil, eventModel.LifecycleStarted)
	if first := f.view.BigTasks[0].FirstTeamID; first == nil || *first != f.team1 {
		t.Fatalf("first = %v", first)
	}
	if first := f.view.BigTasks[1].FirstTeamID; first != nil {
		t.Fatalf("nobody finished B: %v", first)
	}
}

// A reader who may not see which task a solve belongs to gets no progress at all, not zeros.
func TestBigTaskProgressIsWithheldWhenSolvesAreAnonymous(t *testing.T) {
	f := newBigTaskFixture()
	timeline := []EventScoreTimelineEntryView{f.solve(f.team1, uuid.Nil, 1)}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, timeline, everything, nil, eventModel.LifecycleStarted)
	if f.view.BigTasks != nil || f.view.Scoreboard[0].TaskDone != nil {
		t.Fatalf("progress shown for anonymous solves: %+v", f.view)
	}
	if (participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailFull}).showsTaskProgress() != true {
		t.Fatal("names and full detail show the progress")
	}
	if (participantVisibility{solves: eventConfigModel.SolvesNames, detail: eventConfigModel.DetailTotals}).showsTaskProgress() {
		t.Fatal("totals only detail hides the progress")
	}
}

func TestBigTaskProgressHidesTheOwnTeamWhenItsPointsAreHidden(t *testing.T) {
	f := newBigTaskFixture()
	vis := everything
	vis.ownPoints = false
	timeline := []EventScoreTimelineEntryView{f.solve(f.team1, f.a1, 1)}
	own := f.team1
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, timeline, vis, &own, eventModel.LifecycleStarted)
	if got := f.view.Scoreboard[0].TaskDone; got[0] != 0 {
		t.Fatalf("own solves must stay hidden: %v", got)
	}
}

func TestCutKeepsProgressOnlyForShownRowsAndOnlyWhenNeeded(t *testing.T) {
	source := fullSnapshot()
	first, other := source.Scoreboard[0].TeamID, source.Scoreboard[4].TeamID
	for index := range source.Scoreboard {
		source.Scoreboard[index].TaskDone = []int32{1}
	}
	source.BigTasks = []BigTaskResultView{{ID: uuid.Must(uuid.NewV7()), Name: "A", Total: 2, FirstTeamID: &other}}

	got := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3, BigTasks: true})
	if len(got.Scoreboard) != 3 || len(got.BigTasks) != 1 || got.Scoreboard[0].TaskDone[0] != 1 {
		t.Fatalf("shown rows keep progress: %+v", got)
	}
	if got.BigTasks[0].FirstTeamID != nil {
		t.Fatal("the first finisher is named only when its row is shown")
	}
	if source.BigTasks[0].FirstTeamID == nil {
		t.Fatal("the cut must not touch the source")
	}
	_ = first

	got = cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, BigTasks: true})
	if got.BigTasks[0].FirstTeamID == nil {
		t.Fatal("the first finisher shown with all rows")
	}

	got = cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3})
	if got.BigTasks != nil || got.Scoreboard[0].TaskDone != nil {
		t.Fatalf("a table without progress columns gets none: %+v", got)
	}
	got = cutResultsForScreen(source, eventContentModel.LiveDataNeeds{SolvesLast: 2, BigTasks: true})
	for _, team := range got.Scoreboard {
		if team.TaskDone != nil {
			t.Fatalf("a team named only by a solve line carries no progress: %+v", team)
		}
	}
}

func TestOwnFirstFinishSurvivesTheCut(t *testing.T) {
	own, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	full := []BigTaskResultView{{Name: "A", Total: 2, FirstTeamID: &own}, {Name: "B", Total: 1, FirstTeamID: &other}}
	cut := []BigTaskResultView{{Name: "A", Total: 2}, {Name: "B", Total: 1}}
	got := keepOwnFirstFinish(cut, full, own)
	if got[0].FirstTeamID == nil || *got[0].FirstTeamID != own || got[1].FirstTeamID != nil {
		t.Fatalf("only the own team is named: %+v", got)
	}
	if cut[0].FirstTeamID != nil {
		t.Fatal("the cut must not be changed")
	}
	if got = keepOwnFirstFinish(nil, full, own); got != nil {
		t.Fatalf("no tasks cut, none named: %+v", got)
	}
}

// A public screen names only the big tasks a participant could see with their questions: the part has begun and the task
// is open, or was open and closed on its own time.
func TestBigTaskColumnsOnlyForTasksThatAreOrWereOpen(t *testing.T) {
	f := newBigTaskFixture()
	yesterday, tomorrow := f.base.Add(-24*time.Hour), f.base.Add(24*time.Hour)
	hiddenPart, spare, byButton, byTime, closed := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	rows := []postgres.ListEventBigTaskQuestionsRow{
		f.row(f.taskA, "Open", 1, f.a1),
		f.row(hiddenPart, "Hidden part", 2, uuid.Must(uuid.NewV7())),
		f.row(spare, "Spare, not opened", 3, uuid.Must(uuid.NewV7())),
		f.row(byButton, "Opened by the button", 4, uuid.Must(uuid.NewV7())),
		f.row(byTime, "Opens tomorrow", 5, uuid.Must(uuid.NewV7())),
		f.row(closed, "Closed on its time", 6, uuid.Must(uuid.NewV7())),
	}
	rows[1].StagePhase = int16(eventModel.StagePhaseUpcoming)
	rows[2].OpenMode = int16(eventExerciseModel.OpenByButton)
	rows[3].OpenMode, rows[3].OpenedAt = int16(eventExerciseModel.OpenByButton), pgtype.Timestamptz{Time: yesterday, Valid: true}
	rows[4].OpenMode, rows[4].OpenAt = int16(eventExerciseModel.OpenAtTime), pgtype.Timestamptz{Time: tomorrow, Valid: true}
	rows[5].CloseAt = pgtype.Timestamptz{Time: yesterday, Valid: true}
	f.u = &EventUseCase{eventChallenges: eventChallengeRepo.New(bigTaskQueries{rows: rows})}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, nil, everything, nil, eventModel.LifecycleStarted)
	var names []string
	for _, task := range f.view.BigTasks {
		names = append(names, task.Name)
	}
	if len(names) != 3 || names[0] != "Open" || names[1] != "Opened by the button" || names[2] != "Closed on its time" {
		t.Fatalf("named tasks = %v", names)
	}

	// Before the start of the event nothing is named, whatever the places say.
	f.view = ResultsSnapshotView{Scoreboard: f.view.Scoreboard}
	f.u.attachBigTaskProgress(context.Background(), uuid.Must(uuid.NewV7()), &f.view, nil, everything, nil, eventModel.LifecyclePublished)
	if f.view.BigTasks != nil {
		t.Fatalf("tasks named before the start: %+v", f.view.BigTasks)
	}
}

var _ = eventContentModel.LiveSceneRunning
