package eventself

import (
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A participant and a guest get what the standard results screen draws: team names, points and solves with their
// time. No people, no answers, no service fields, whatever the use case view carries.
func TestResultsSnapshotCarriesOnlyWhatTheScreenDraws(t *testing.T) {
	at := time.Now()
	team := uuid.Must(uuid.NewV7())
	body, err := json.Marshal(toResultsSnapshotResponse(eventUseCase.ResultsSnapshotView{
		Scoreboard: []eventUseCase.ScoreboardEntryView{{Rank: 1, TeamID: team, TeamName: "Red", NameIsReal: true, Points: 100, Solved: 1, LastSolveAt: &at}},
		Timeline:   []eventUseCase.EventScoreTimelineEntryView{{EventTeamID: team, EventChallengeID: uuid.Must(uuid.NewV7()), ChallengeName: "Web", Points: 100, SolvedAt: at}},
	}))
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Scoreboard []map[string]any
		Timeline   []map[string]any
	}
	if err = json.Unmarshal(body, &got); err != nil {
		t.Fatal(err)
	}
	keys := func(m map[string]any) []string {
		out := make([]string, 0, len(m))
		for k := range m {
			out = append(out, k)
		}
		slices.Sort(out)
		return out
	}
	for name, pair := range map[string][2][]string{
		"row":      {keys(got.Scoreboard[0]), {"NameHidden", "Points", "Rank", "Solved", "TaskDone", "TeamID", "TeamName"}},
		"timeline": {keys(got.Timeline[0]), {"ChallengeName", "EventChallengeID", "EventTeamID", "Points", "SolvedAt"}},
	} {
		for _, key := range pair[0] {
			if !slices.Contains(pair[1], key) {
				t.Errorf("%s carries %q", name, key)
			}
		}
	}
}
