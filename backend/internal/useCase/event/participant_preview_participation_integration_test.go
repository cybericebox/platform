package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// "My participation" of the demonstration counts what a team's page counts: the same answers to a flag task and to a
// quiz, under an event limit of wrong answers. A quiz takes any number of answers and is no solve of the results.
func TestDemonstrationParticipationLikeATeam(t *testing.T) {
	for _, quiz := range []bool{false, true} {
		t.Run(map[bool]string{false: "flag", true: "quiz"}[quiz], func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
			uc := event.NewEventUseCase(event.Dependencies{
				Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
				SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
			})
			f.run(t, `UPDATE event_configs SET max_flag_attempts = 3 WHERE event_id = $1`, f.eventID)
			f.run(t, `UPDATE users SET first_name = 'Olena', last_name = 'Koval' WHERE id = $1`, f.ownerID)
			var version, variant, task uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT s.exercise_version_id, (v.variants->0->>'id')::uuid, c.task_id
				FROM event_challenges c JOIN event_exercises s ON s.id = c.event_exercise_id JOIN exercise_versions v ON v.id = s.exercise_version_id
				WHERE c.id = $1`, f.staticChallenge).Scan(&version, &variant, &task))

			right, wrong := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
			if quiz {
				pick := exerciseModel.Task{ID: task, Name: "Pick", Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
					Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{{ID: right, Text: "ARP", Correct: true}, {ID: wrong, Text: "FTP"}},
				}}}
				stored, err := json.Marshal(pick)
				require.NoError(t, err)
				f.run(t, `UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0}', $2::jsonb) WHERE id = $1`, version, string(stored))
				snapshot, err := eventChallengeModel.SnapshotForTask(pick)
				require.NoError(t, err)
				key, err := eventChallengeModel.AnswerKeyFor(pick)
				require.NoError(t, err)
				f.run(t, `UPDATE team_challenges SET snapshot = $2, answer_key = $3, expected_flag = '' WHERE event_challenge_id = $1`, f.staticChallenge, snapshot, key)
				f.run(t, `UPDATE event_challenges SET task_type = $2, points = 0, snapshot = $3 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeMany, snapshot)
			}
			answer := func(correct bool) (string, eventChallengeModel.Choice) {
				if quiz {
					return "", eventChallengeModel.Choice{Options: []uuid.UUID{map[bool]uuid.UUID{true: right, false: wrong}[correct]}}
				}
				return map[bool]string{true: "ICE{x}", false: "ICE{wrong}"}[correct], eventChallengeModel.Choice{}
			}
			settings, err := uc.PutPreviewSettings(ctx, f.eventID, f.ownerID, event.PreviewSettingsInput{Selections: []event.PreviewSelection{{ExerciseVersionID: version, VariantID: variant}}})
			require.NoError(t, err)
			selection := settings.Selections[0].ID

			// Two wrong answers and the right one; a quiz takes more wrong ones than the event's limit of flags.
			sent := []bool{false, false, true}
			if quiz {
				sent = []bool{false, false, false, false, false, true}
			}
			for _, correct := range sent {
				text, choice := answer(correct)
				_, err = uc.SubmitPreviewFlag(ctx, f.eventID, f.ownerID, selection, task, text, choice)
				require.NoError(t, err)
			}
			board, err := uc.PreviewBoard(ctx, f.eventID, f.ownerID)
			require.NoError(t, err)
			demo := board.Challenges[0]

			for _, correct := range sent {
				text, choice := answer(correct)
				_, err = uc.SubmitChallenge(context.Background(), f.eventID, f.captainID, f.staticChallenge, event.SubmitChallengeInput{
					Answer: text, Choice: choice, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now(),
				})
				require.NoError(t, err)
			}
			team, err := uc.GetParticipationStats(context.Background(), f.eventID, f.captainID)
			require.NoError(t, err)

			// The results list only flag tasks: the demonstration tells them apart by the answer type on its board.
			require.EqualValues(t, map[bool]int{false: 1, true: 0}[quiz], team.Solved)
			require.Len(t, team.Team.Solves, int(team.Solved))
			require.Equal(t, team.Team.Attempts, int64(demo.PreviewAttempts), "attempts")
			require.Equal(t, team.Team.CorrectAttempts, int64(demo.PreviewCorrectAttempts), "correct")
			require.Equal(t, team.Team.FirstBloods == 1, demo.PreviewFirstBlood, "icebreaker")
			require.EqualValues(t, team.Points, *demo.AwardedPoints, "points")
			require.Nil(t, demo.MaxAttempts)
			require.NotNil(t, demo.SolvedBy)
			// Nothing real is shown: the demonstration names its own made-up person.
			require.Equal(t, "Учасник 1", demo.SolvedBy.Name)
			shown, err := json.Marshal(board)
			require.NoError(t, err)
			for _, real := range []string{"Olena", "Koval", "owner@"} {
				require.NotContains(t, string(shown), real)
			}
			solves, err := uc.PreviewSolves(ctx, f.eventID, f.ownerID, selection, task)
			require.NoError(t, err)
			require.Len(t, solves.Items, 1)
			require.Equal(t, "Учасник 1", solves.Items[0].TeamName)
		})
	}
}
