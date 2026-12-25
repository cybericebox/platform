package event

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventResultRepo"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

func TestRestrictedSolveChangeTable(t *testing.T) {
	own, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	solved := func(team uuid.UUID) eventResultRepo.Change {
		payload, _ := json.Marshal(teamChallengeResultChange{TeamID: team, EventChallengeID: uuid.Must(uuid.NewV7())})
		return eventResultRepo.Change{Kind: eventResultRepo.ChangeTeamChallengeSolved, Payload: payload}
	}
	recalculated := eventResultRepo.Change{Kind: eventResultRepo.ChangeScoreboardRecalculated, Payload: json.RawMessage(`{}`)}
	names := participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailFull, team: eventConfigModel.TeamDetailNormal}
	cases := []struct {
		name   string
		vis    participantVisibility
		change eventResultRepo.Change
		want   bool
	}{
		{"names, other team", names, solved(other), false},
		{"names, own team", names, solved(own), false},
		{"count hides who solved what", participantVisibility{solves: eventConfigModel.SolvesCount, ownPoints: true, detail: eventConfigModel.DetailFull}, solved(other), true},
		{"hidden hides who solved what", participantVisibility{solves: eventConfigModel.SolvesHidden, ownPoints: true, detail: eventConfigModel.DetailFull}, solved(other), true},
		{"totals hides solves", participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailTotals}, solved(other), true},
		{"own points hidden, own team", participantVisibility{solves: eventConfigModel.SolvesNames, detail: eventConfigModel.DetailFull}, solved(own), true},
		{"own points hidden, other team", participantVisibility{solves: eventConfigModel.SolvesNames, detail: eventConfigModel.DetailFull}, solved(other), false},
		{"a reload carries no solve", participantVisibility{solves: eventConfigModel.SolvesHidden, detail: eventConfigModel.DetailTotals}, recalculated, false},
		{"unreadable payload is withheld", names, eventResultRepo.Change{Kind: eventResultRepo.ChangeTeamChallengeSolved, Payload: json.RawMessage(`nope`)}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := restrictedSolveChange(tc.vis, &own, tc.change); got != tc.want {
				t.Fatalf("restricted = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestPresentSnapshotTable(t *testing.T) {
	own, other, task := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	at := time.Now()
	rows := []ScoreboardEntryView{
		{Rank: 1, TeamID: other, TeamName: "Red", Points: 200, Solved: 2, LastSolveAt: &at},
		{Rank: 2, TeamID: own, TeamName: "Blue", Points: 100, Solved: 1, LastSolveAt: &at},
	}
	timeline := []EventScoreTimelineEntryView{
		{EventTeamID: other, EventChallengeID: task, ChallengeName: "Web", Points: 200, SolvedAt: at},
		{EventTeamID: own, EventChallengeID: task, ChallengeName: "Web", Points: 100, SolvedAt: at},
	}
	cases := []struct {
		name        string
		vis         participantVisibility
		solved      bool
		timelineLen int
		taskNamed   bool
		ownPoints   int64
		ownRank     int32
		otherPoints int64
	}{
		{"everything", everything, true, 2, true, 100, 2, 200},
		{"count", participantVisibility{solves: eventConfigModel.SolvesCount, ownPoints: true, detail: eventConfigModel.DetailFull}, true, 2, false, 100, 2, 200},
		{"hidden", participantVisibility{solves: eventConfigModel.SolvesHidden, ownPoints: true, detail: eventConfigModel.DetailFull}, true, 2, false, 100, 2, 200},
		{"totals", participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailTotals}, false, 0, false, 100, 2, 200},
		{"own points hidden", participantVisibility{solves: eventConfigModel.SolvesNames, detail: eventConfigModel.DetailFull}, true, 1, true, 0, 0, 200},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			outRows, outTimeline := tc.vis.presentSnapshot(rows, timeline, &own)
			if len(outTimeline) != tc.timelineLen {
				t.Fatalf("timeline = %+v", outTimeline)
			}
			for _, item := range outTimeline {
				if named := item.EventChallengeID != uuid.Nil || item.ChallengeName != ""; named != tc.taskNamed {
					t.Fatalf("task named = %v in %+v", named, item)
				}
			}
			for _, row := range outRows {
				if (row.Solved > 0 || row.LastSolveAt != nil) != tc.solved {
					t.Fatalf("solves shown = %v in %+v", !tc.solved, row)
				}
				if row.TeamID == own && (row.Points != tc.ownPoints || row.Rank != tc.ownRank) {
					t.Fatalf("own row = %+v", row)
				}
				if row.TeamID == other && row.Points != tc.otherPoints {
					t.Fatalf("other row = %+v", row)
				}
			}
			// the shared (cached) inputs are never edited
			if rows[1].Points != 100 || rows[1].Rank != 2 || timeline[0].EventChallengeID != task {
				t.Fatal("the shared snapshot was modified")
			}
		})
	}
}

func TestApplyTeamDetailMinimalKeepsOnlySolvedAndAttemptsLeft(t *testing.T) {
	used, left := int32(2), int32(3)
	at := time.Now()
	build := func() []OwnChallengeView {
		return []OwnChallengeView{{SolvedAt: &at, AttemptsLeft: &left, AttemptsUsed: &used, SolvedBy: &SolverView{Name: "Ada"}, LastAnswer: &LastAnswerView{Answer: "x"}}}
	}
	for _, tc := range []struct {
		detail eventConfigModel.TeamDetail
		rich   bool
	}{
		{eventConfigModel.TeamDetailMinimal, false}, {eventConfigModel.TeamDetailNormal, true}, {eventConfigModel.TeamDetailFull, true}, {"", true},
	} {
		views := build()
		participantVisibility{team: tc.detail}.applyTeamDetail(views)
		v := views[0]
		if v.SolvedAt == nil || v.AttemptsLeft == nil {
			t.Fatalf("%q: solved and attempts left always stay: %+v", tc.detail, v)
		}
		if tc.rich != (v.SolvedBy != nil && v.AttemptsUsed != nil && v.LastAnswer != nil) || (!tc.rich && (v.SolvedBy != nil || v.AttemptsUsed != nil || v.LastAnswer != nil)) {
			t.Fatalf("%q: detail of own work = %+v", tc.detail, v)
		}
	}
}

func TestSolveCountersFollowTheSolvesSetting(t *testing.T) {
	for _, tc := range []struct {
		solves     string
		scoreboard string
		audience   eventContentModel.PageVisibility
		want       bool
	}{
		{"names", "public", eventContentModel.PageVisibilityPublic, true},
		{"count", "public", eventContentModel.PageVisibilityPublic, true},
		{"hidden", "public", eventContentModel.PageVisibilityPublic, false},
		{"hidden", "public", eventContentModel.PageVisibilityParticipant, false},
		{"hidden", "public", eventContentModel.PageVisibilityManager, true},
		// the migration keeps what was shown: a private scoreboard stays participants-only
		{"names", "private", eventContentModel.PageVisibilityPublic, false},
		{"names", "private", eventContentModel.PageVisibilityParticipant, true},
	} {
		values := map[string]any{"event.scoreboardVisibility": tc.scoreboard, solvesVisibilityKey: tc.solves}
		for _, name := range []string{"event.solveCount", "event.solvedChallengeCount"} {
			if got := variableAllowed(name, tc.audience, values); got != tc.want {
				t.Errorf("%s with solves=%s scoreboard=%s audience=%v: %v, want %v", name, tc.solves, tc.scoreboard, tc.audience, got, tc.want)
			}
		}
	}
}
