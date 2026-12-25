package eventAnalytics

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
)

// A team counts once per option whatever its attempts, and variants are counted apart.
func TestCountChoicesCountsATeamOncePerOption(t *testing.T) {
	a, b := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	x, y := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	snapshot := []byte(`{"answer":{"type":"many","options":[{"id":"` + x.String() + `","text":"X"},{"id":"` + y.String() + `","text":"Y"}]}}`)
	key, _ := json.Marshal(map[string]any{"type": "many", "correct": []uuid.UUID{x}})
	chose := func(team uuid.UUID, variant int32, ids ...uuid.UUID) eventAnalyticsRepo.ChoiceAnswer {
		raw, _ := json.Marshal(map[string]any{"options": ids})
		return eventAnalyticsRepo.ChoiceAnswer{TeamID: team, Variant: variant, Answer: string(raw)}
	}
	view, err := countChoices([]eventAnalyticsRepo.TaskVariant{{Index: 0, Snapshot: snapshot, AnswerKey: key}, {Index: 1, Snapshot: snapshot, AnswerKey: key}},
		[]eventAnalyticsRepo.ChoiceAnswer{chose(a, 0, x), chose(a, 0, x, y), chose(b, 0, y), chose(b, 1, x)},
		// A correction of variant 1 accepts Y too.
		[]string{`{"variant":1,"options":["` + y.String() + `"]}`})
	if err != nil {
		t.Fatal(err)
	}
	if len(view.Variants) != 2 {
		t.Fatalf("variants: %+v", view.Variants)
	}
	first := view.Variants[0]
	if first.Teams != 2 || first.Options[0].Teams != 1 || first.Options[1].Teams != 2 || !first.Options[0].Correct || first.Options[1].Correct {
		t.Errorf("variant 0: %+v", first)
	}
	if second := view.Variants[1]; second.Teams != 1 || second.Options[0].Teams != 1 || second.Options[1].Teams != 0 || !second.Options[1].Correct {
		t.Errorf("variant 1: %+v", second)
	}
}
