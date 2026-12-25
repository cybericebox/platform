package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// An event on a linked variant that takes the choice and the spellings of its base: the teams are given that variant,
// answer with the base's item ids, a correction adds another right set for it and the choice analytics counts it.
func TestEventOnALinkedVariantWithInheritedAnswers(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	now := time.Now()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}

	right, also, wrong := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	task := func(name string, answer exerciseModel.AnswerCheck) exerciseModel.Task {
		return exerciseModel.Task{ID: uuid.Must(uuid.NewV7()), Name: name, Difficulty: exerciseModel.DifficultyEasy,
			Description: json.RawMessage(`{"blocks":[]}`), Check: exerciseModel.Check{Answer: &answer}}
	}
	base := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: []exerciseModel.Task{
		task("Pick", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{
			{ID: right, Text: "ARP", Correct: true}, {ID: also, Text: "DNS", Correct: true}, {ID: wrong, Text: "FTP"}}}),
		task("Spell", exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Accept: []string{"nginx"}, IgnoreCase: true}),
	}}
	base.Topology.Devices = []exerciseModel.Device{}
	version := exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{base, {
		ID: uuid.Must(uuid.NewV7()), Index: 1, LinkedTo: uuid.NullUUID{UUID: base.ID, Valid: true},
	}}}
	require.NoError(t, version.SyncLinkedVariants())

	exercises := exerciseRepo.New(f.db.Queries)
	entry, err := exerciseModel.NewExercise("Linked answers", "", nil, uuid.Nil, now)
	require.NoError(t, err)
	entry.AccessLevel, entry.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: f.eventID, Valid: true}
	entry, err = exercises.Create(ctx, entry)
	require.NoError(t, err)
	draft, err := exercises.ForceUpsertDraft(ctx, entry.ID, uuid.Must(uuid.NewV7()), version, now, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, entry.ID, now)
	require.NoError(t, err)
	attachment, err := f.db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: uuid.Must(uuid.NewV7()), EventID: f.eventID, ExerciseID: entry.ID, ExerciseVersionID: draft.ID,
		VariantMode: 1, FixedVariantIndex: pgtype.Int4{Int32: 1, Valid: true}, Revision: 1, CreatedAt: now,
	})
	require.NoError(t, err)
	challenges := make([]uuid.UUID, len(base.Tasks))
	for i, value := range version.Variants[1].Tasks {
		snapshot, snapErr := eventChallengeModel.SnapshotForTask(value)
		require.NoError(t, snapErr)
		created, createErr := f.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{
			ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: value.ID, Points: 100, Published: true, Snapshot: snapshot, OrderIndex: int32(i), CreatedAt: now,
		})
		require.NoError(t, createErr)
		challenges[i] = created.ID
	}
	exec(`UPDATE event_challenges SET task_type = $2, points = 0 WHERE id = $1`, challenges[0], eventChallengeModel.TaskTypeMany)

	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	f.pass(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)

	var variant int32
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT variant_index FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, challenges[0]).Scan(&variant))
	require.EqualValues(t, 1, variant, "the team is given the linked variant")

	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	submit := func(challenge uuid.UUID, answer string, ids ...uuid.UUID) bool {
		t.Helper()
		result, submitErr := uc.SubmitChallenge(ctx, f.eventID, captain, challenge, event.SubmitChallengeInput{
			Answer: answer, Choice: eventChallengeModel.Choice{Options: ids}, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now(),
		})
		require.NoError(t, submitErr)
		return result.Correct
	}
	require.True(t, submit(challenges[1], "NGINX"), "the inherited spelling")
	require.False(t, submit(challenges[0], "", right, wrong))

	in := event.QuestionCorrectionInput{EventID: f.eventID, EventChallengeID: challenges[0], Variant: &variant,
		Choice: eventChallengeModel.Choice{Options: []uuid.UUID{right, wrong}}, Reason: "two readings", By: captain}
	preview, err := uc.PreviewAcceptAnswer(ctx, in)
	require.NoError(t, err)
	require.Equal(t, 1, preview.TeamsNewlySolved)
	in.Fingerprint = preview.Fingerprint
	_, err = uc.AcceptAnswer(ctx, in)
	require.NoError(t, err)

	choices, err := uc.ListQuestionChoices(ctx, f.eventID, challenges[0])
	require.NoError(t, err)
	require.Len(t, choices.Variants, 1)
	require.EqualValues(t, 1, choices.Variants[0].Variant)
	require.ElementsMatch(t, []uuid.UUID{right, also}, choices.Variants[0].Key.Options)
	require.Len(t, choices.Variants[0].Accepted, 1)

	analytics := eventAnalytics.New(eventAnalytics.Dependencies{
		Store: eventAnalyticsRepo.New(f.db.Queries), Events: eventRepo.New(f.db.Queries), Configs: eventConfigRepo.New(f.db.Queries),
	})
	counted, err := analytics.GetEventAnalyticsTaskChoices(ctx, f.eventID, challenges[0], nil, nil)
	require.NoError(t, err)
	require.Len(t, counted.Variants, 1)
	require.EqualValues(t, 1, counted.Variants[0].Teams)
	teams := map[uuid.UUID]int64{}
	for _, option := range counted.Variants[0].Options {
		teams[option.ID] = option.Teams
		require.True(t, option.Correct, "%s: right by the key or by the correction", option.Text)
	}
	require.Equal(t, map[uuid.UUID]int64{right: 1, also: 0, wrong: 1}, teams)
}
