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
	names := participantVisibility{solves: eventConfigModel.SolvesNames, team: eventConfigModel.TeamDetailNormal}
	cases := []struct {
		name   string
		vis    participantVisibility
		change eventResultRepo.Change
		want   bool
	}{
		{"names, other team", names, solved(other), false},
		{"names, own team", names, solved(own), false},
		{"count hides who solved what", participantVisibility{solves: eventConfigModel.SolvesCount}, solved(other), true},
		{"hidden hides who solved what", participantVisibility{solves: eventConfigModel.SolvesHidden}, solved(other), true},
		{"a reload carries no solve", participantVisibility{solves: eventConfigModel.SolvesHidden}, recalculated, false},
		{"unreadable payload is withheld", names, eventResultRepo.Change{Kind: eventResultRepo.ChangeTeamChallengeSolved, Payload: json.RawMessage(`nope`)}, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := restrictedSolveChange(tc.vis, tc.change); got != tc.want {
				t.Fatalf("restricted = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestPresentTimelineTable(t *testing.T) {
	task := uuid.Must(uuid.NewV7())
	timeline := []EventScoreTimelineEntryView{{EventTeamID: uuid.Must(uuid.NewV7()), EventChallengeID: task, ChallengeName: "Web", Points: 200, SolvedAt: time.Now()}}
	for _, tc := range []struct {
		solves eventConfigModel.SolvesVisibility
		named  bool
	}{
		{eventConfigModel.SolvesNames, true}, {eventConfigModel.SolvesCount, false}, {eventConfigModel.SolvesHidden, false},
	} {
		out := participantVisibility{solves: tc.solves}.presentTimeline(timeline)
		if len(out) != 1 || out[0].Points != 200 || (out[0].EventChallengeID == task && out[0].ChallengeName == "Web") != tc.named {
			t.Fatalf("%s: %+v", tc.solves, out)
		}
		// the shared (cached) input is never edited
		if timeline[0].EventChallengeID != task {
			t.Fatal("the shared timeline was modified")
		}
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
