package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// formByOrganizer fixes one roster as the organizers do, admitting it when it is outside the size limits.
func formByOrganizer(ctx context.Context, uc *event.EventUseCase, eventID, teamID, by uuid.UUID) error {
	in := event.FormTeamsInput{TeamID: &teamID, Teams: 1, AdmitOutside: true}
	_, err := uc.FormManagedTeams(ctx, eventID, by, in)
	if eventTeamModel.ErrEventTeamRosterChanged.Err().Is(err) {
		in.Outside = []uuid.UUID{teamID}
		_, err = uc.FormManagedTeams(ctx, eventID, by, in)
	}
	return err
}

// «Зафіксувати склад команд»: a team outside the size limits is left alone unless asked for, and then is admitted by
// hand; a question whose numbers are no longer true writes nothing.
func TestFixingRostersAsksAboutTeamsOutsideTheLimits(t *testing.T) {
	f := newToolsFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE event_teams SET formed_at = NULL, admitted_manually = false, admission_locked = false WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	open := f.count(t, `SELECT count(*) FROM event_teams WHERE event_id = $1 AND formed_at IS NULL AND NOT moderators AND NOT individual`, f.eventID)
	require.Positive(t, open)
	var small uuid.UUID
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET member_count = event_min_team_size(event_id) WHERE event_id = $1 AND NOT moderators AND NOT individual`, f.eventID)
	require.NoError(t, err)
	require.NoError(t, f.db.Pool.QueryRow(ctx, `UPDATE event_teams SET member_count = 0 WHERE id = (SELECT id FROM event_teams WHERE event_id = $1 AND NOT moderators AND NOT individual ORDER BY name LIMIT 1) RETURNING id`, f.eventID).Scan(&small))
	outside := []uuid.UUID{small}
	formed := func() int {
		return f.count(t, `SELECT count(*) FROM event_teams WHERE event_id = $1 AND formed_at IS NOT NULL AND NOT moderators`, f.eventID)
	}

	_, err = f.uc.FormManagedTeams(ctx, f.eventID, f.ownerID, event.FormTeamsInput{Teams: open})
	require.ErrorIs(t, err, eventTeamModel.ErrEventTeamRosterChanged.Err(), "the question named no team outside the limits")
	require.Zero(t, formed())

	got, err := f.uc.FormManagedTeams(ctx, f.eventID, f.ownerID, event.FormTeamsInput{Teams: open, Outside: outside})
	require.NoError(t, err)
	require.Equal(t, event.FormTeamsResult{Fixed: open - len(outside), Skipped: len(outside)}, got)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_teams WHERE id = $1 AND (formed_at IS NOT NULL OR admitted_manually)`, small))

	got, err = f.uc.FormManagedTeams(ctx, f.eventID, f.ownerID, event.FormTeamsInput{Teams: len(outside), Outside: outside, AdmitOutside: true})
	require.NoError(t, err)
	require.Equal(t, event.FormTeamsResult{Fixed: len(outside)}, got)
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_teams WHERE id = $1 AND formed_at IS NOT NULL AND admitted_manually`, small))
}
