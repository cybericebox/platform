package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The lists of a part name an individual team by the person (the pseudonym), never by the technical name of the solo team.
func TestStageTeamListsUseThePublicNameInAnIndividualEvent(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "stagenames")
	setHintChargeMode(t, db, f.event, 0) // makes the config row
	rtExec(t, db, `UPDATE event_configs SET allow_pseudonyms = true WHERE event_id = $1`, f.event)
	solo := ctNewTeam(t, db, f, "Solo-technical-name", false, true)
	rtExec(t, db, `UPDATE event_teams SET individual = true WHERE id = $1`, solo.id)
	rtExec(t, db, `UPDATE event_participants SET pseudonym = 'Fox' WHERE event_id = $1 AND user_id = $2`, f.event, solo.user)
	stage := stMustStage(t, db, f.event, "Final", 0, 1)
	rtExec(t, db, `INSERT INTO event_stage_teams (stage_id, event_id, team_id, added_at) VALUES ($1, $2, $3, now())`, stage, f.event, solo.id)
	rtExec(t, db, `UPDATE event_stages SET participants_mode = 1 WHERE id = $1`, stage)

	chosen, err := db.Queries.ListEventStageTeams(ctx, postgres.ListEventStageTeamsParams{StageID: stage, EventID: f.event})
	if err != nil || len(chosen) != 1 || chosen[0].Name != "Fox" {
		t.Fatalf("chosen teams: %+v %v", chosen, err)
	}
	in, err := db.Queries.ListEventTeamsInStage(ctx, postgres.ListEventTeamsInStageParams{StageID: stage, EventID: f.event})
	if err != nil || len(in) != 1 || in[0].Name != "Fox" {
		t.Fatalf("teams of the part: %+v %v", in, err)
	}
	// the one that sent an answer
	rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.challenge, stage)
	anAttempt(t, db, f, solo.id, solo.board, false, anStart)
	took, err := db.Queries.ListTeamsThatTookPartInStage(ctx, postgres.ListTeamsThatTookPartInStageParams{StageID: uuid.NullUUID{UUID: stage, Valid: true}, EventID: f.event})
	if err != nil || len(took) != 1 || took[0].Name != "Fox" {
		t.Fatalf("teams that took part: %+v %v", took, err)
	}
}
