package event

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
)

func fullSnapshot() ResultsSnapshotView {
	tasks, points := int64(12), int64(3000)
	entries := make([]ScoreboardEntryView, 0, 6)
	timeline := make([]EventScoreTimelineEntryView, 0, 6)
	for range 6 {
		team := uuid.Must(uuid.NewV7())
		entries = append(entries, ScoreboardEntryView{TeamID: team, TeamName: "Team"})
		timeline = append(timeline, EventScoreTimelineEntryView{EventTeamID: team, ChallengeName: "Task", Points: 100})
	}
	return ResultsSnapshotView{Revision: 9, Scoreboard: entries, Timeline: timeline, TotalTeams: 6, Tasks: &tasks, MaxPoints: &points}
}

func TestCutResultsForScreenKeepsOnlyWhatTheBlocksRead(t *testing.T) {
	for _, tc := range []struct {
		name                 string
		needs                eventContentModel.LiveDataNeeds
		wantRows, wantSolves int
		wantTasks            bool
	}{
		{"a screen with no results blocks reads nothing", eventContentModel.LiveDataNeeds{}, 0, 0, false},
		{"the table reads the teams, not the solves", eventContentModel.LiveDataNeeds{Scoreboard: true}, 6, 0, false},
		{"the podium reads three rows", eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3}, 3, 0, false},
		{"the chart reads teams and solves", eventContentModel.LiveDataNeeds{Scoreboard: true, Timeline: true}, 6, 6, false},
		{"facts read the task count", eventContentModel.LiveDataNeeds{Tasks: true}, 0, 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := cutResultsForScreen(fullSnapshot(), tc.needs)
			if len(got.Scoreboard) != tc.wantRows || len(got.Timeline) != tc.wantSolves || (got.Tasks != nil) != tc.wantTasks || (got.MaxPoints != nil) != tc.wantTasks {
				t.Fatalf("rows=%d solves=%d tasks=%v max=%v", len(got.Scoreboard), len(got.Timeline), got.Tasks, got.MaxPoints)
			}
			if got.Scoreboard == nil || got.Timeline == nil {
				t.Fatal("an empty part must be an empty list, not null")
			}
			if got.Revision != 9 || got.TotalTeams != 6 {
				t.Fatalf("the revision and the team count stay: %+v", got)
			}
		})
	}
	// The source is not changed: the snapshot is shared by every viewer.
	source := fullSnapshot()
	cutResultsForScreen(source, eventContentModel.LiveDataNeeds{Scoreboard: true, ScoreboardRows: 3})
	if len(source.Scoreboard) != 6 {
		t.Fatal("the cut must not touch the source rows")
	}
}

func TestCutChangesForScreen(t *testing.T) {
	changes := []LiveResultChangeView{{Revision: 1, Kind: "team_challenge_solved"}, {Revision: 2, Kind: "scoreboard_recalculated"}}
	if got := cutChangesForScreen(changes, eventContentModel.LiveDataNeeds{Tasks: true}); len(got) != 0 || got == nil {
		t.Fatalf("a screen without scoreboard and solves takes no changes: %v", got)
	}
	for _, needs := range []eventContentModel.LiveDataNeeds{{Scoreboard: true}, {Timeline: true}} {
		if got := cutChangesForScreen(changes, needs); len(got) != 2 {
			t.Fatalf("needs %+v keep the changes: %v", needs, got)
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
