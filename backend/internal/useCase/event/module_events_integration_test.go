package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A module with theory, a choice and a matching table goes the whole way: attached with the points of its table,
// given to the team, read and answered.
func TestAModuleWithTheoryAndChoicesIsAttachedAndPlayed(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	now := time.Now()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	id := func() uuid.UUID { return uuid.Must(uuid.NewV4()) }
	description := json.RawMessage(`{"blocks":[]}`)
	right, wrong, leftA, rightA, leftB, rightB := id(), id(), id(), id(), id(), id()
	variant := exerciseModel.Variant{Tasks: []exerciseModel.Task{
		{ID: uuid.Must(uuid.NewV7()), Name: "Read", Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{{Type: exerciseModel.ContentText, Doc: description}}},
		{ID: uuid.Must(uuid.NewV7()), Name: "Pick", Description: description, Difficulty: exerciseModel.DifficultyHard, Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
			Type: exerciseModel.AnswerTypeOne, Options: []exerciseModel.AnswerOption{{ID: right, Text: "ARP", Correct: true}, {ID: wrong, Text: "FTP"}}}}},
		{ID: uuid.Must(uuid.NewV7()), Name: "Match", Description: description, Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
			Type: exerciseModel.AnswerTypeMatch, Pairs: []exerciseModel.AnswerPair{{LeftID: leftA, Left: "22", RightID: rightA, Right: "SSH"}, {LeftID: leftB, Left: "443", RightID: rightB, Right: "HTTPS"}}}}},
	}}
	variant.Topology.Devices = []exerciseModel.Device{}
	exercises := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise("Module "+id().String()[:8], "desc", []string{"web"}, uuid.Nil, now)
	require.NoError(t, err)
	value.AccessLevel, value.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: f.eventID, Valid: true}
	value, err = exercises.Create(ctx, value)
	require.NoError(t, err)
	draft, err := exercises.ForceUpsertDraft(ctx, value.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, now, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, value.ID, now)
	require.NoError(t, err)
	exec(`UPDATE exercises SET scope = 0 WHERE id = $1`, value.ID)

	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	attached, err := uc.AttachExercise(ctx, f.eventID, event.AttachExerciseInput{ExerciseVersionID: draft.ID, VariantMode: eventExerciseModel.VariantModePerTeam}, f.ownerID)
	require.NoError(t, err)
	require.NoError(t, showModule(ctx, uc, f.eventID, attached.ID, eventExerciseModel.OpenWithPart))
	challenge := func(name string) (challengeID uuid.UUID, taskType eventChallengeModel.TaskType, points int32) {
		t.Helper()
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT id, task_type, points FROM event_challenges WHERE event_exercise_id = $1 AND snapshot->>'name' = $2`,
			attached.ID, name).Scan(&challengeID, &taskType, &points))
		return challengeID, taskType, points
	}
	theory, theoryType, _ := challenge("Read")
	pick, pickType, pickPoints := challenge("Pick")
	match, matchType, matchPoints := challenge("Match")
	require.Equal(t, []eventChallengeModel.TaskType{eventChallengeModel.TaskTypeTheory, eventChallengeModel.TaskTypeOne, eventChallengeModel.TaskTypeMatch},
		[]eventChallengeModel.TaskType{theoryType, pickType, matchType})
	require.Zero(t, pickPoints, "only a flag task has a value")
	require.Zero(t, matchPoints)

	f.pass(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	require.NoError(t, uc.MarkTheoryRead(ctx, f.eventID, captain, theory))
	for challengeID, choice := range map[uuid.UUID]eventChallengeModel.Choice{
		pick:  {Options: []uuid.UUID{right}},
		match: {Matches: []eventChallengeModel.Match{{Left: leftB, Right: rightB}, {Left: leftA, Right: rightA}}},
	} {
		result, submitErr := uc.SubmitChallenge(ctx, f.eventID, captain, challengeID, event.SubmitChallengeInput{Choice: choice, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
		require.NoError(t, submitErr)
		require.True(t, result.Correct)
	}
	var scored int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_solved_scores_at($1, NULL, NULL)`, f.eventID).Scan(&scored))
	require.Zero(t, scored, "the module is done, nothing of it is scored")
}
