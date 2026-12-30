package event_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// roleOfEvent makes a role of the event with the rights and a person who holds it.
func (f *flagAttemptFixture) roleOfEvent(t *testing.T, key string, held ...rights.Right) (person uuid.UUID) {
	t.Helper()
	person = uuid.Must(uuid.NewV7())
	f.run(t, `INSERT INTO users (id, email, status, created_at) VALUES ($1, $2, 'active', now())`, person, key+"@example.test")
	f.run(t, `INSERT INTO access_roles (key, name, kind, event_id) VALUES ($1, $1, 'event', $2)`, key, f.eventID)
	// With what they require, as the role editor stores them.
	for _, right := range append([]rights.Right{"event.see", rights.EventOpen, rights.EventTasksView, rights.EventLabsView}, held...) {
		f.run(t, `INSERT INTO access_role_rights (role_key, right_key) VALUES ($1, $2)`, key, string(right))
	}
	f.run(t, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, $3)`, f.eventID, person, key)
	return person
}

func (f *flagAttemptFixture) plays(t *testing.T, userID uuid.UUID) bool {
	t.Helper()
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
	got, err := f.uc.AsOrganisersTeam(ctx, f.eventID, userID)
	require.NoError(t, err)
	_, marked := participantModel.HiddenTeamOf(got, f.eventID, userID)
	return marked
}

func TestHiddenTeamNeedsBothRightsHeldAtTheEvent(t *testing.T) {
	f := newFlagAttemptFixture(t)
	require.False(t, f.plays(t, f.roleOfEvent(t, "only_preview", rights.EventPreview)))
	require.False(t, f.plays(t, f.roleOfEvent(t, "only_modteam", rights.EventLabsModteam)))
	require.True(t, f.plays(t, f.roleOfEvent(t, "both", rights.EventPreview, rights.EventLabsModteam)))

}

// A platform role with both rights plays too; its person is listed in the team once they have opened or sent something.
func TestHiddenTeamOfAPlatformAdmin(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.run(t, `UPDATE events SET infrastructure_allowed = true WHERE id = $1`, f.eventID)
	org := f.organiser(t)
	teamID, _ := participantModel.HiddenTeamOf(org, f.eventID, f.ownerID)
	admin := uuid.Must(uuid.NewV7())
	f.run(t, `INSERT INTO users (id, email, status, created_at) VALUES ($1, 'platform@example.test', 'active', now())`, admin)
	f.run(t, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('user', $1, 'admin')`, admin)
	require.True(t, f.plays(t, admin))

	member := func() bool {
		return f.count(t, `SELECT count(*) FROM hidden_team_members($1) AS member(user_id) WHERE user_id = $2`, f.eventID, admin) == 1
	}
	clients := func() bool {
		ids, err := f.db.Queries.ListEventLabAccessClients(context.Background(), teamID)
		require.NoError(t, err)
		return slices.Contains(ids, admin)
	}
	require.False(t, member())
	require.False(t, clients())
	f.run(t, `INSERT INTO event_activity (event_id, user_id, team_id, kind, at) VALUES ($1, $2, $3, 'task_opened', now())`, f.eventID, admin, teamID)
	require.True(t, member())
	require.True(t, clients())
	require.True(t, slices.Contains(mustClients(t, f, teamID), f.ownerID), "the people of the event roles are members from the start")
}

func mustClients(t *testing.T, f *flagAttemptFixture, teamID uuid.UUID) []uuid.UUID {
	t.Helper()
	ids, err := f.db.Queries.ListEventLabAccessClients(context.Background(), teamID)
	require.NoError(t, err)
	return ids
}

func TestHiddenTeamAccessFollowsTheRights(t *testing.T) {
	both := []rights.Right{rights.EventPreview, rights.EventLabsModteam}
	cases := map[string]func(t *testing.T, f *flagAttemptFixture, person uuid.UUID){
		"the grant is taken back": func(t *testing.T, f *flagAttemptFixture, person uuid.UUID) {
			f.run(t, `DELETE FROM event_access_grants WHERE event_id = $1 AND subject_id = $2`, f.eventID, person)
		},
		"the role loses the right": func(t *testing.T, f *flagAttemptFixture, person uuid.UUID) {
			f.run(t, `DELETE FROM access_role_rights WHERE role_key = 'players' AND right_key = 'event.preview'`)
		},
		"the grant runs out": func(t *testing.T, f *flagAttemptFixture, person uuid.UUID) {
			// The end passes without any write: the pass of the lab access notices it.
			f.run(t, `UPDATE event_access_grants SET expires_at = now() + interval '1 second' WHERE event_id = $1 AND subject_id = $2`, f.eventID, person)
			time.Sleep(1100 * time.Millisecond)
			require.NoError(t, f.db.Queries.ApplyExpiredHiddenTeamAccess(context.Background()))
		},
	}
	for name, take := range cases {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			f.run(t, `UPDATE events SET infrastructure_allowed = true WHERE id = $1`, f.eventID)
			f.organiser(t)
			person := f.roleOfEvent(t, "players", both...)
			require.True(t, f.plays(t, person))
			f.run(t, `INSERT INTO user_vpn_configs (id, user_id, scope, scope_ref, config, created_at, updated_at)
				VALUES (gen_random_uuid(), $1, 'event', $2, 'x', now(), now())`, person, f.eventID)
			revision := func() int {
				return f.count(t, `SELECT COALESCE(max(s.desired_revision), 0) FROM event_lab_access_syncs s JOIN event_teams t ON t.id = s.event_team_id WHERE t.event_id = $1 AND t.moderators`, f.eventID)
			}
			before := revision()

			take(t, f, person)

			require.False(t, f.plays(t, person))
			require.Greater(t, revision(), before)
			require.Zero(t, f.count(t, `SELECT count(*) FROM user_vpn_configs WHERE user_id = $1`, person))
			require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_lab_client_drops WHERE event_id = $1 AND user_id = $2`, f.eventID, person))

			// The pass of the expired grants does nothing more once it has been followed.
			settled := revision()
			require.NoError(t, f.db.Queries.ApplyExpiredHiddenTeamAccess(context.Background()))
			require.Equal(t, settled, revision())
		})
	}
}
