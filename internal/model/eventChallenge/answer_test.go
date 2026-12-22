package eventChallengeModel_test

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

func ids(n int) []uuid.UUID {
	out := make([]uuid.UUID, n)
	for i := range out {
		out[i] = uuid.Must(uuid.NewV4())
	}
	return out
}

func answerTask(answer exerciseModel.AnswerCheck) exerciseModel.Task {
	return exerciseModel.Task{Name: "Q", Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.Check{Answer: &answer}}
}

func keyOf(t *testing.T, task exerciseModel.Task) eventChallengeModel.AnswerKey {
	t.Helper()
	raw, err := eventChallengeModel.AnswerKeyFor(task)
	require.NoError(t, err)
	var key eventChallengeModel.AnswerKey
	require.NoError(t, json.Unmarshal(raw, &key))
	return key
}

func view(t *testing.T, task exerciseModel.Task) (json.RawMessage, eventChallengeModel.SnapshotAnswer) {
	t.Helper()
	snapshot, err := eventChallengeModel.SnapshotForTask(task)
	require.NoError(t, err)
	return snapshot, eventChallengeModel.AnswerOfSnapshot(snapshot)
}

func TestSeveralOptionsAreJudgedAndTheSnapshotSaysNothing(t *testing.T) {
	id := ids(4)
	task := answerTask(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{
		{ID: id[0], Text: "a", Correct: true}, {ID: id[1], Text: "b", Correct: true}, {ID: id[2], Text: "c"}, {ID: id[3], Text: "d"},
	}})
	require.Equal(t, eventChallengeModel.TaskTypeMany, eventChallengeModel.TaskTypeOf(task))
	snapshot, answer := view(t, task)
	require.Len(t, answer.Options, 4)
	require.NotContains(t, string(snapshot), "correct")
	key := keyOf(t, task)
	judge := func(chosen ...uuid.UUID) int16 {
		stored, err := answer.CanonicalChoice(eventChallengeModel.Choice{Options: chosen})
		require.NoError(t, err)
		return key.Credit(stored, len(answer.Options))
	}
	require.EqualValues(t, 1000, judge(id[1], id[0]))
	require.EqualValues(t, 500, judge(id[0]))
	require.EqualValues(t, 0, judge(id[0], id[2]))
	require.EqualValues(t, 0, judge(id[0], id[1], id[2], id[3]))
	for name, choice := range map[string]eventChallengeModel.Choice{
		"none": {}, "unknown": {Options: ids(1)}, "twice": {Options: []uuid.UUID{id[0], id[0]}},
		"pairs": {Matches: []eventChallengeModel.Match{{Left: id[0], Right: id[1]}}},
	} {
		_, err := answer.CanonicalChoice(choice)
		require.Error(t, err, name)
	}
}

func TestMatchingIsJudgedByThePairs(t *testing.T) {
	id := ids(5)
	task := answerTask(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMatch, Pairs: []exerciseModel.AnswerPair{
		{LeftID: id[0], Left: "22", RightID: id[1], Right: "SSH"}, {LeftID: id[2], Left: "443", RightID: id[3], Right: "HTTPS"},
	}, Distractors: []exerciseModel.AnswerItem{{ID: id[4], Text: "FTP"}}})
	_, answer := view(t, task)
	require.Len(t, answer.Left, 2)
	require.Len(t, answer.Right, 3)
	key := keyOf(t, task)
	judge := func(first, second uuid.UUID) int16 {
		stored, err := answer.CanonicalChoice(eventChallengeModel.Choice{Matches: []eventChallengeModel.Match{{Left: id[2], Right: second}, {Left: id[0], Right: first}}})
		require.NoError(t, err)
		return key.Credit(stored, 0)
	}
	require.EqualValues(t, 1000, judge(id[1], id[3]))
	require.EqualValues(t, 500, judge(id[1], id[4]))
	require.EqualValues(t, 0, judge(id[3], id[1]))
	_, err := answer.CanonicalChoice(eventChallengeModel.Choice{Matches: []eventChallengeModel.Match{{Left: id[0], Right: id[1]}, {Left: id[2], Right: id[1]}}})
	require.Error(t, err, "one right item twice")
}

func TestListedTextAndPinnedValuesHaveTheirOwnJudging(t *testing.T) {
	task := answerTask(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Accept: []string{"ARP"}, IgnoreCase: true})
	require.EqualValues(t, 1000, keyOf(t, task).Credit(" arp ", 0))
	require.EqualValues(t, 0, keyOf(t, task).Credit("dns", 0))
	for _, pinned := range []exerciseModel.AnswerCheck{{Type: exerciseModel.AnswerTypeFlag}, {Type: exerciseModel.AnswerTypeText, Values: []string{"a"}}} {
		raw, err := eventChallengeModel.AnswerKeyFor(answerTask(pinned))
		require.NoError(t, err)
		require.Nil(t, raw)
	}
}

func TestTheOrderIsStableForATeamAndDiffersBetweenTeams(t *testing.T) {
	options := make([]exerciseModel.AnswerOption, 8)
	for i, id := range ids(8) {
		options[i] = exerciseModel.AnswerOption{ID: id, Text: strings.Repeat("x", i+1), Correct: i == 0}
	}
	snapshot, _ := view(t, answerTask(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeOne, Options: options}))
	order := func(team uuid.UUID) []uuid.UUID {
		var out []uuid.UUID
		for _, option := range eventChallengeModel.AnswerOfSnapshot(eventChallengeModel.OrderedFor(snapshot, team)).Options {
			out = append(out, option.ID)
		}
		return out
	}
	teams := ids(5)
	require.Equal(t, order(teams[0]), order(teams[0]))
	differ := false
	for _, team := range teams[1:] {
		differ = differ || !slices.Equal(order(teams[0]), order(team))
	}
	require.True(t, differ)
}

func TestWrongMarksTakePointsAwayAndMarkingEverythingGivesNothing(t *testing.T) {
	id := ids(4)
	mostlyRight := eventChallengeModel.AnswerKey{Type: exerciseModel.AnswerTypeMany, Correct: id[:3]}
	credit := func(key eventChallengeModel.AnswerKey, chosen ...uuid.UUID) int16 {
		raw, err := json.Marshal(eventChallengeModel.Choice{Options: chosen})
		require.NoError(t, err)
		return key.Credit(string(raw), 4)
	}
	require.EqualValues(t, 0, credit(mostlyRight, id...), "everything marked")
	require.EqualValues(t, 666, credit(mostlyRight, id[0], id[1]))
	require.EqualValues(t, 0, credit(mostlyRight, id[0], id[3]))
	// No wrong option to mark: nothing can be taken away.
	all := eventChallengeModel.AnswerKey{Type: exerciseModel.AnswerTypeMany, Correct: id}
	require.EqualValues(t, 500, credit(all, id[0], id[1]))
}
