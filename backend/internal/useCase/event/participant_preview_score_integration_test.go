package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The demonstration scores a solve as the results score a team's: the same hint, the same answer, the same award, under
// every scoring of a task, the bonus of the first solves and both ways of charging a hint.
func TestDemonstrationScoresLikeATeam(t *testing.T) {
	for name, c := range map[string]struct{ mode, charge int }{
		"static": {0, 0}, "popularity": {1, 0}, "ladder": {2, 0}, "time": {3, 0}, "static, hints charged at once": {0, 1},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
			hint := uuid.Must(uuid.NewV7())
			f.run(t, `UPDATE events SET scoring_mode = $2, dynamic_min_percent = 20, dynamic_floor_at_percent = 100,
				first_solve_bonus_1 = 10, first_solve_bonus_2 = 5, first_solve_bonus_3 = 3 WHERE id = $1`, f.eventID, c.mode)
			f.run(t, `UPDATE event_configs SET hint_charge_mode = $2 WHERE event_id = $1`, f.eventID, c.charge)
			f.run(t, `INSERT INTO event_scoring_populations (event_id, units_count, captured_at) VALUES ($1, 2, now())`, f.eventID)
			f.run(t, `UPDATE event_challenges SET points = 400, hints_enabled = true, hints = jsonb_build_array(jsonb_build_object('id', $2::text, 'text', 'look here', 'level', 'nudge')),
				hint_costs = jsonb_build_object($2::text, 50) WHERE id = $1`, f.staticChallenge, hint.String())
			f.run(t, `UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,hints}', jsonb_build_array(jsonb_build_object('id', $2::text, 'text', 'look here', 'level', 'nudge')))
				WHERE id = (SELECT s.exercise_version_id FROM event_challenges c JOIN event_exercises s ON s.id = c.event_exercise_id WHERE c.id = $1)`, f.staticChallenge, hint.String())
			f.run(t, `UPDATE team_challenges SET hints = (SELECT hints FROM event_challenges WHERE id = $1) WHERE event_challenge_id = $1`, f.staticChallenge)
			var version, variant, task uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT s.exercise_version_id, (v.variants->0->>'id')::uuid, c.task_id
				FROM event_challenges c JOIN event_exercises s ON s.id = c.event_exercise_id JOIN exercise_versions v ON v.id = s.exercise_version_id
				WHERE c.id = $1`, f.staticChallenge).Scan(&version, &variant, &task))
			settings, err := f.uc.PutPreviewSettings(ctx, f.eventID, f.ownerID, event.PreviewSettingsInput{Selections: []event.PreviewSelection{{ExerciseVersionID: version, VariantID: variant}}})
			require.NoError(t, err)
			selection := settings.Selections[0].ID

			_, err = f.uc.UnlockPreviewHint(ctx, f.eventID, f.ownerID, selection, task, hint, nil)
			require.NoError(t, err)
			_, err = f.uc.SubmitPreviewFlag(ctx, f.eventID, f.ownerID, selection, task, "ICE{x}", eventChallengeModel.Choice{})
			require.NoError(t, err)
			board, err := f.uc.PreviewBoard(ctx, f.eventID, f.ownerID)
			require.NoError(t, err)
			demo := board.Challenges[0]
			require.NotNil(t, demo.AwardedPoints)

			// What a real team does afterwards changes nothing of the demonstration.
			views, err := f.uc.ListOwnChallenges(context.Background(), f.eventID, f.captainID)
			require.NoError(t, err)
			var own uuid.UUID
			for _, v := range views {
				if v.EventChallengeID == f.staticChallenge {
					own = v.ID
				}
			}
			_, err = f.uc.UnlockHint(context.Background(), f.eventID, f.captainID, f.staticChallenge, hint, nil)
			require.NoError(t, err)
			result, err := f.submit("ICE{x}")
			require.NoError(t, err)
			require.True(t, result.Correct)
			views, err = f.uc.ListOwnChallenges(context.Background(), f.eventID, f.captainID)
			require.NoError(t, err)
			compared := false
			for _, v := range views {
				if v.ID != own {
					continue
				}
				compared = true
				t.Logf("team %d, demonstration %d, bonus %d", *v.AwardedPoints, *demo.AwardedPoints, demo.FirstSolveBonus)
				require.NotNil(t, v.AwardedPoints)
				// The demonstration is the first to solve in a world of its own: where the number of solves sets the
				// value, it takes the whole value, not what a team of this event gets.
				if c.mode == 1 {
					require.EqualValues(t, 390, *demo.AwardedPoints, "awarded")
				} else {
					require.EqualValues(t, *v.AwardedPoints, *demo.AwardedPoints, "awarded")
				}
				require.EqualValues(t, *v.HintPenalty, *demo.HintPenalty, "penalty")
				require.Equal(t, v.FirstSolveBonus, demo.FirstSolveBonus, "bonus")
			}
			require.True(t, compared)
			after, err := f.uc.PreviewBoard(ctx, f.eventID, f.ownerID)
			require.NoError(t, err)
			require.EqualValues(t, *demo.AwardedPoints, *after.Challenges[0].AwardedPoints, "a real team's solve moved the demonstration")
			require.True(t, after.Challenges[0].PreviewFirstBlood)
		})
	}
}
