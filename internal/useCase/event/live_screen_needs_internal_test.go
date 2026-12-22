package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
)

// fullSnapshot: six teams in places 1..6, each with one solve of its own task,
// the solve of place 1 the latest.
func fullSnapshot() ResultsSnapshotView {
	tasks, points := int64(12), int64(3000)
	base := time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC)
	entries := make([]ScoreboardEntryView, 0, 6)
	timeline := make([]EventScoreTimelineEntryView, 0, 6)
	for index := range 6 {
		team := uuid.Must(uuid.NewV7())
		entries = append(entries, ScoreboardEntryView{Rank: int32(index + 1), TeamID: team, TeamName: "Team", Points: int64(600 - index*100), Solved: 1})
		timeline = append(timeline, EventScoreTimelineEntryView{EventTeamID: team, EventChallengeID: uuid.Must(uuid.NewV7()), ChallengeName: "Task", Points: 100, SolvedAt: base.Add(time.Duration(6-index) * time.Minute)})
	}
	return ResultsSnapshotView{Revision: 9, Scoreboard: entries, Timeline: timeline, TotalTeams: 6, Tasks: &tasks, MaxPoints: &points}
}

func TestCutResultsForScreenKeepsOnlyWhatTheBlocksRead(t *testing.T) {
	for _, tc := range []struct {
		name                 string
		needs                eventContentModel.LiveDataNeeds
		wantRows, wantSolves int
		wantTasks            bool
		wantTotal            int
	}{
		{"a screen with no results blocks reads nothing", eventContentModel.LiveDataNeeds{}, 0, 0, false, 0},
		{"the table reads the teams, not the solves", eventContentModel.LiveDataNeeds{Scoreboard: true, Tasks: true}, 6, 0, true, 0},
		{"the podium reads three rows", eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3, Tasks: true}, 3, 0, true, 0},
		{"the chart reads its lines and their solves", eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 2, TimelineTeams: 2}, 2, 2, false, 0},
		{"the solves feed reads its rows and only names", eventContentModel.LiveDataNeeds{SolvesLast: 2}, 2, 2, false, 0},
		{"the first solves feed", eventContentModel.LiveDataNeeds{SolvesFirst: 3}, 3, 3, false, 0},
		{"facts read the task count and the team count", eventContentModel.LiveDataNeeds{Tasks: true, TotalTeams: true}, 0, 0, true, 6},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := cutResultsForScreen(fullSnapshot(), tc.needs)
			if len(got.Scoreboard) != tc.wantRows || len(got.Timeline) != tc.wantSolves || (got.Tasks != nil) != tc.wantTasks || (got.MaxPoints != nil) != tc.wantTasks {
				t.Fatalf("rows=%d solves=%d tasks=%v max=%v", len(got.Scoreboard), len(got.Timeline), got.Tasks, got.MaxPoints)
			}
			if got.Scoreboard == nil || got.Timeline == nil {
				t.Fatal("an empty part must be an empty list, not null")
			}
			if got.Revision != 9 || got.TotalTeams != tc.wantTotal {
				t.Fatalf("the revision stays, the team count only when shown: %+v", got)
			}
		})
	}
	// The source is not changed: the snapshot is shared by every viewer.
	source := fullSnapshot()
	cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3})
	if len(source.Scoreboard) != 6 || len(source.Timeline) != 6 {
		t.Fatal("the cut must not touch the source")
	}
}

// The solves feed shows team names but not the table of places: the teams it
// names come without place and points.
func TestSolvesFeedNamesTeamsWithoutPlacesOrPoints(t *testing.T) {
	source := fullSnapshot()
	got := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{SolvesLast: 2})
	for _, team := range got.Scoreboard {
		if team.Rank != 0 || team.Points != 0 || team.Solved != 0 || team.TeamName == "" {
			t.Fatalf("a named team must carry only its name: %+v", team)
		}
	}
	// The latest solves are those of the first places here (6 minutes to 1).
	if got.Timeline[0].EventTeamID != source.Scoreboard[0].TeamID && got.Timeline[1].EventTeamID != source.Scoreboard[0].TeamID {
		t.Fatalf("the latest solves are kept: %+v", got.Timeline)
	}
}

func TestChartGetsOnlySolvesOfItsLines(t *testing.T) {
	source := fullSnapshot()
	got := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 2, TimelineTeams: 2})
	allowed := map[uuid.UUID]bool{source.Scoreboard[0].TeamID: true, source.Scoreboard[1].TeamID: true}
	for _, item := range got.Timeline {
		if !allowed[item.EventTeamID] {
			t.Fatalf("a solve of a team outside the chart lines: %+v", item)
		}
	}
}

func TestFactsAreReadyNumbersNotTheSolveList(t *testing.T) {
	source := fullSnapshot()
	got := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{FactSolves: true, FactSolvedTasks: true, FactFirstSolve: true})
	if len(got.Timeline) != 0 {
		t.Fatalf("facts must not carry the solve list: %+v", got.Timeline)
	}
	if got.Facts == nil || got.Facts.Solves != 6 || got.Facts.SolvedTasks != 6 || got.Facts.FirstSolve == nil {
		t.Fatalf("facts = %+v", got.Facts)
	}
	// The first solve is the earliest: the team of place 6.
	if got.Facts.FirstSolve.EventTeamID != source.Scoreboard[5].TeamID {
		t.Fatalf("first solve = %+v", got.Facts.FirstSolve)
	}
	if len(got.Scoreboard) != 1 || got.Scoreboard[0].TeamID != source.Scoreboard[5].TeamID || got.Scoreboard[0].Points != 0 {
		t.Fatalf("only the name of the first solver comes with the fact: %+v", got.Scoreboard)
	}
	if none := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Tasks: true}); none.Facts != nil {
		t.Fatal("no facts without a fact block")
	}
}

func TestCutChangesForScreen(t *testing.T) {
	at := time.Now()
	changes := []LiveResultChangeView{{Revision: 1, Kind: "team_challenge_solved", Payload: []byte(`{"TeamID":"x"}`), CreatedAt: at}, {Revision: 2, Kind: "team_challenge_solved", Payload: []byte(`{"TeamID":"y"}`), CreatedAt: at}}
	if got := cutChangesForScreen(changes, eventContentModel.LiveDataNeeds{Tasks: true}); len(got) != 0 || got == nil {
		t.Fatalf("a screen without scoreboard and solves takes no changes: %v", got)
	}
	for _, needs := range []eventContentModel.LiveDataNeeds{{Scoreboard: true}, {SolvesLast: 3}} {
		got := cutChangesForScreen(changes, needs)
		if len(got) != 1 || got[0].Kind != "scoreboard_recalculated" || got[0].Revision != 2 || string(got[0].Payload) != "{}" {
			t.Fatalf("needs %+v: a cut reader hears only that the board was recalculated: %+v", needs, got)
		}
	}
}

// The freeze of a screen link is one setting of the event, LiveFreeze: it acts
// on the results of every screen alike, whatever blocks the screen has.
func TestLiveFreezeActsOnEveryScreenRead(t *testing.T) {
	now := time.Now().UTC()
	finish := now.Add(30 * time.Minute)
	policy := resultsPolicy{
		cfg:     eventConfigModel.EventConfig{Results: eventConfigModel.ResultsSettings{FreezeEnabled: true, FreezeMinutes: 60, LiveFreeze: true}},
		event:   eventModel.Event{Lifecycle: eventModel.Lifecycle{Configured: true, PublishAt: now.Add(-24 * time.Hour), StartAt: now.Add(-time.Hour), FinishAt: &finish}},
		manager: true,
	}
	if view := policy.freeze(now, true); !view.Applied {
		t.Fatalf("a screen read must be frozen when LiveFreeze is on: %+v", view)
	}
	policy.cfg.Results.LiveFreeze = false
	if view := policy.freeze(now, true); view.Applied || !view.Active {
		t.Fatalf("with LiveFreeze off the screens stay live while the freeze is active: %+v", view)
	}
}

func TestWithOwnRow(t *testing.T) {
	full := fullSnapshot().Scoreboard
	own := full[4].TeamID
	// Inside the shown places: nothing is added.
	if got := withOwnRow(full[:5], full, own, 0); len(got) != 5 {
		t.Fatalf("own row inside the places is not repeated: %d", len(got))
	}
	// Below the last shown place: the full entry follows the rows.
	got := withOwnRow(full[:2], full, own, 2)
	if len(got) != 3 || got[2].TeamID != own || got[2].Rank != 5 || got[2].Points != full[4].Points {
		t.Fatalf("own row below the places: %+v", got)
	}
	// A team that is only named (no place, no points) is completed, not repeated.
	named := append(append([]ScoreboardEntryView{}, full[:2]...), ScoreboardEntryView{TeamID: own, TeamName: full[4].TeamName})
	got = withOwnRow(named, full, own, 2)
	if len(got) != 3 || got[2].Rank != 5 {
		t.Fatalf("a named own team gets its place: %+v", got)
	}
	// A viewer who is not on the board (no team yet) changes nothing; the source rows stay as they were.
	if got = withOwnRow(full[:2], full, uuid.Must(uuid.NewV7()), 2); len(got) != 2 {
		t.Fatalf("unknown team: %+v", got)
	}
	if len(full) != 6 {
		t.Fatal("the full rows must not change")
	}
}

// Partial credit and the penalty of a hint are lines of the timeline, never solves: not in the facts nor in the lists.
func TestFactsAndSolveListsCountSolvesOnly(t *testing.T) {
	source := fullSnapshot()
	team := source.Scoreboard[0].TeamID
	early := source.Timeline[5].SolvedAt.Add(-time.Hour)
	source.Timeline = append(source.Timeline,
		EventScoreTimelineEntryView{EventTeamID: team, EventChallengeID: uuid.Must(uuid.NewV7()), Points: 50, SolvedAt: early, Partial: true},
		EventScoreTimelineEntryView{EventTeamID: team, EventChallengeID: uuid.Must(uuid.NewV7()), Points: -10, SolvedAt: early})
	got := cutResultsForScreen(source, eventContentModel.LiveDataNeeds{FactSolves: true, FactSolvedTasks: true, FactFirstSolve: true})
	if got.Facts.Solves != 6 || got.Facts.SolvedTasks != 6 || got.Facts.FirstSolve.EventTeamID != source.Scoreboard[5].TeamID {
		t.Fatalf("facts = %+v, first %+v", got.Facts, got.Facts.FirstSolve)
	}
	for _, needs := range []eventContentModel.LiveDataNeeds{{SolvesLast: 20}, {SolvesFirst: 20}} {
		if got := cutResultsForScreen(source, needs); len(got.Timeline) != 6 {
			t.Fatalf("needs %+v: %d lines, want the 6 solves", needs, len(got.Timeline))
		}
	}
}
