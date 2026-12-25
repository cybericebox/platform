package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

type laterPartTask struct {
	exerciseID, attachmentID, taskID, challengeID, fileID, hintID, coverID uuid.UUID
}

// secrets are the strings no answer to a participant may hold before the part opens.
func (l laterPartTask) secrets() []string {
	return []string{"SECRET-", l.attachmentID.String(), l.challengeID.String(), l.taskID.String(), l.fileID.String(), l.hintID.String()}
}

func (f *standFixture) attachSecret(t *testing.T, part uuid.UUID) laterPartTask {
	t.Helper()
	ctx := context.Background()
	now := time.Now()
	out := laterPartTask{taskID: uuid.Must(uuid.NewV7()), fileID: uuid.Must(uuid.NewV7()), hintID: uuid.Must(uuid.NewV7()), coverID: uuid.Must(uuid.NewV7())}
	exercises := exerciseRepo.New(f.db.Queries)
	value, err := exerciseModel.NewExercise("SECRET-EXERCISE", "desc", []string{"web"}, uuid.Nil, now)
	require.NoError(t, err)
	value.AccessLevel, value.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: f.eventID, Valid: true}
	value, err = exercises.Create(ctx, value)
	require.NoError(t, err)
	out.exerciseID = value.ID
	variant := exerciseModel.Variant{Index: 0, Tasks: []exerciseModel.Task{{
		ID: out.taskID, Name: "SECRET-TASK", Description: json.RawMessage(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy,
		Check: exerciseModel.FlagCheck("ICE{x}"), Attachments: []exerciseModel.AttachmentRef{{FileID: out.fileID, Name: "SECRET-FILE"}},
		Hints: []exerciseModel.Hint{{ID: out.hintID, Text: "SECRET-HINT", Level: exerciseModel.HintLevelNudge}},
	}}}
	variant.Topology.Devices = []exerciseModel.Device{}
	draft, err := exercises.ForceUpsertDraft(ctx, value.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{
		Name: "SECRET-EXERCISE", Variants: []exerciseModel.Variant{variant}, Narrative: exerciseModel.Narrative{CoverFileID: &out.coverID},
	}, now, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, value.ID, now)
	require.NoError(t, err)
	attachment, err := f.db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: uuid.Must(uuid.NewV7()), EventID: f.eventID, ExerciseID: value.ID, ExerciseVersionID: draft.ID,
		VariantMode: 1, FixedVariantIndex: pgtype.Int4{Int32: 0, Valid: true}, Revision: 1, CreatedAt: now,
	})
	require.NoError(t, err)
	out.attachmentID = attachment.ID
	challenge, err := f.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: out.taskID,
		Points: 100, Published: true, Snapshot: []byte(`{"name":"SECRET-TASK"}`), CreatedAt: now,
	})
	require.NoError(t, err)
	out.challengeID = challenge.ID
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_challenges SET hints_enabled = true, hints = jsonb_build_array(jsonb_build_object('id', $2::text, 'level', 'nudge')) WHERE id = $1`, challenge.ID, out.hintID.String())
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, attachment.ID, part)
	require.NoError(t, err)
	return out
}

// The tasks of a later part are prepared and published long before it opens. Until then nothing of them is reachable
// by a direct call with their ids, and no answer to a participant names them.
func TestLaterPartTasksAreClosedToDirectCalls(t *testing.T) {
	for name, byButton := range map[string]bool{"on schedule": false, "by the button": true} {
		t.Run(name, func(t *testing.T) {
			f := newStandFixture(t)
			f.uc.SetLifecycleControls(true)
			ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
			exec := func(query string, args ...any) {
				t.Helper()
				_, err := f.db.Pool.Exec(ctx, query, args...)
				require.NoError(t, err)
			}
			var captain uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
			exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
			f.shiftLifecycle(t, -time.Hour, 10*time.Hour)
			part := uuid.Must(uuid.NewV7())
			startMode := 0
			if byButton {
				startMode = 1
			}
			exec(`INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, start_mode, created_at, updated_at)
				VALUES ($1, $2, 'Final', now() + interval '5 hours', now() + interval '6 hours', $3, now(), now())`, part, f.eventID, startMode)
			exec(`UPDATE event_configs SET scoreboard_visibility = $2 WHERE event_id = $1`, f.eventID, int16(eventConfigModel.VisibilityPublic))
			secret := f.attachSecret(t, part)
			f.pass(t)
			require.EqualValues(t, 2, f.readiness(t, f.blueID, secret.challengeID), "published long before the part opens")

			calls := func() map[string]error {
				out := map[string]error{}
				_, out["submit"] = f.uc.SubmitChallenge(ctx, f.eventID, captain, secret.challengeID, event.SubmitChallengeInput{Answer: "ICE{x}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
				_, out["hint"] = f.uc.UnlockHint(ctx, f.eventID, captain, secret.challengeID, secret.hintID)
				_, _, out["file"] = f.uc.StreamOwnChallengeAttachment(ctx, f.eventID, captain, secret.challengeID, secret.fileID)
				_, _, out["cover"] = f.uc.StreamOwnBigTaskCover(ctx, f.eventID, captain, secret.attachmentID)
				_, out["solves"] = f.uc.ListChallengeSolves(ctx, f.eventID, captain, secret.challengeID, uuid.Nil, 30)
				out["open"] = f.uc.OpenOwnChallenge(ctx, f.eventID, captain, secret.challengeID)
				_, out["attempts"] = f.uc.ListOwnChallengeAttempts(ctx, f.eventID, captain, secret.challengeID)
				_, out["lab status"] = f.uc.GetOwnChallengeRuntime(ctx, f.eventID, captain, secret.challengeID)
				out["lab checks"] = f.uc.RunOwnChallengeChecks(ctx, f.eventID, captain, secret.challengeID)
				_, out["report"] = f.uc.SendFairPlayReport(ctx, f.eventID, captain, event.SendFairPlayReportInput{Kind: fairPlayCaseModel.ReportProblem, ChallengeID: secret.challengeID, Body: "b"})
				return out
			}
			for call, err := range calls() {
				require.Error(t, err, call)
				require.False(t, errors.Is(err, mediaModel.ErrMediaStorageNotConfigured.Err()), "%s passed the gate", call)
			}
			require.Zero(t, f.count(t, `SELECT count(*) FROM challenge_attempts a JOIN team_challenges tc ON tc.id = a.team_challenge_id WHERE tc.event_challenge_id = $1`, secret.challengeID))
			require.Zero(t, f.count(t, `SELECT count(*) FROM team_challenge_hint_unlocks u JOIN team_challenges tc ON tc.id = u.team_challenge_id WHERE tc.event_challenge_id = $1`, secret.challengeID))

			// Everything a participant, a viewer of the public results or a screen reads.
			reads := map[string]func() (any, error){
				"board":         func() (any, error) { return f.uc.ListOwnBoard(ctx, f.eventID, captain) },
				"team results":  func() (any, error) { return f.uc.GetOwnTeamResults(ctx, f.eventID, captain) },
				"participation": func() (any, error) { return f.uc.GetParticipationStats(ctx, f.eventID, captain) },
				"results": func() (any, error) {
					// the organiser's full view: everything a results block or a screen shows a participant is a cut of it
					return f.uc.GetResultsSnapshot(ctx, f.eventID, event.ResultsAccess{UserID: &f.ownerID}, false)
				},
				"live screen": func() (any, error) {
					return f.uc.GetResultsSnapshot(ctx, f.eventID, event.ResultsAccess{UserID: &f.ownerID}, true)
				},
			}
			for read, call := range reads {
				view, err := call()
				require.NoError(t, err, read)
				body, err := json.Marshal(view)
				require.NoError(t, err)
				for _, value := range secret.secrets() {
					require.NotContains(t, string(body), value, read)
				}
			}

			// The same calls pass once the part has started: what refused them was the part.
			exec(`UPDATE event_stages SET planned_opens_at = CASE WHEN start_mode = 1 THEN opens_at END,
				planned_closes_at = CASE WHEN start_mode = 1 THEN closes_at END, started_at = CASE WHEN start_mode = 1 THEN now() END,
				opens_at = now(), closes_at = now() + interval '1 hour' WHERE id = $1`, part)
			after := calls()
			for _, call := range []string{"submit", "hint", "solves", "open", "attempts", "report"} {
				require.NoError(t, after[call], call)
			}
			for _, call := range []string{"file", "cover"} {
				require.ErrorIs(t, after[call], mediaModel.ErrMediaStorageNotConfigured.Err(), call)
			}
			require.NotErrorIs(t, after["lab status"], eventChallengeModel.ErrEventChallengeNotFound.Err())

			// A part for chosen teams keeps its prepared tasks closed to a team it does not list, open or not.
			exec(`UPDATE event_stages SET participants_mode = 1 WHERE id = $1`, part)
			for call, err := range calls() {
				if call == "open" {
					continue // recorded once per window: the earlier opening answers for it
				}
				require.Error(t, err, call)
				require.False(t, errors.Is(err, mediaModel.ErrMediaStorageNotConfigured.Err()), "%s passed the gate", call)
			}
			board, err := f.uc.ListOwnBoard(ctx, f.eventID, captain)
			require.NoError(t, err)
			body, err := json.Marshal(board)
			require.NoError(t, err)
			for _, value := range secret.secrets() {
				require.NotContains(t, string(body), value)
			}
		})
	}
}
