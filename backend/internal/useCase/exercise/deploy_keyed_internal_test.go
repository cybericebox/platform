package exercise

import (
	"testing"

	"github.com/gofrs/uuid"

	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Tasks with options or spellings pin no value, so a test run judges them by their key, as an event does.
func TestTestRunJudgesOptionsAndSpellings(t *testing.T) {
	right, wrong := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	variant := exerciseModel.Variant{Tasks: []exerciseModel.Task{
		{ID: uuid.Must(uuid.NewV4()), Name: "Pick", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany,
			Options: []exerciseModel.AnswerOption{{ID: right, Text: "ARP", Correct: true}, {ID: wrong, Text: "FTP"}}}}},
		{ID: uuid.Must(uuid.NewV4()), Name: "Spell", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText,
			Accept: []string{"nmap", "Nmap scanner"}, IgnoreCase: true}}},
	}}
	flags, pinned, err := pinTestAnswers(variant)
	if err != nil || len(flags) != 2 || len(pinned.Tasks) != 0 {
		t.Fatalf("flags %+v, pinned %v, %v", flags, pinned.Tasks, err)
	}
	options := func(ids ...uuid.UUID) eventChallengeModel.Choice { return eventChallengeModel.Choice{Options: ids} }
	for _, c := range []struct {
		name   string
		task   int
		typed  string
		choice eventChallengeModel.Choice
		right  bool
		fails  bool
	}{
		{name: "the right option", task: 0, choice: options(right), right: true},
		{name: "everything marked", task: 0, choice: options(right, wrong)},
		{name: "typed instead of chosen", task: 0, typed: "ARP", choice: options(right), fails: true},
		{name: "another task's item", task: 0, choice: options(uuid.Must(uuid.NewV4())), fails: true},
		{name: "a listed spelling", task: 1, typed: " nmap SCANNER ", right: true},
		{name: "another word", task: 1, typed: "netcat"},
		{name: "options for a text", task: 1, choice: options(right), fails: true},
	} {
		got, err := testAnswerMatches(flags[c.task], c.typed, c.choice)
		if got != c.right || (err != nil) != c.fails {
			t.Errorf("%s: %v, %v", c.name, got, err)
		}
	}
}
