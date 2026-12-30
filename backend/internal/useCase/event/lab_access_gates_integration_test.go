package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A page that starts to ask for agreement again stops the labs a person already reaches: the change alone asks for the
// laboratory access again, the policy gives their client nothing, and the confirmation gives it back.
func TestLabAccessFollowsThePagesToConfirm(t *testing.T) {
	f, _, _, _ := prepareLifecycle(t)
	ctx := context.Background()
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role)
		VALUES ($1, $2, $3, now(), $4, 0) ON CONFLICT (event_id, user_id) DO UPDATE SET status = EXCLUDED.status, team_id = EXCLUDED.team_id`,
		f.eventID, captain, int16(participantModel.StatusApproved), f.blueID)
	require.NoError(t, err)
	agent := &revisionAccessAgent{standAgent: f.agent}
	uc := event.NewEventUseCase(event.Dependencies{Repo: f.db.Queries, Infra: agent, InfrastructureCapability: standCapability{}})
	accessMonitoring(t, f, testLabGroup(f.eventID, f.blueID), "boot-1", nil, "")

	reach := func() []string {
		t.Helper()
		agent.policies = nil
		require.NoError(t, uc.ReconcilePendingLabAccess(ctx))
		var labs []string
		found := false
		for _, policy := range agent.policies {
			for _, client := range policy {
				if client.Name == labBindingModel.ParticipantClientName(captain) {
					labs, found = client.AllowedLabs, true
				}
			}
		}
		require.True(t, found, "the captain's client is in the policy")
		return labs
	}
	require.NoError(t, uc.RequestLabAccessSync(ctx, f.blueID))
	open := reach()
	require.NotEmpty(t, open)

	page := uuid.Must(uuid.NewV7())
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_pages (id, event_id, slug, title, document, created_at, updated_at, published_at)
		VALUES ($1, $2, 'rules', 'Rules', '{"blocks":[]}'::jsonb, now(), now(), now())`, page, f.eventID)
	require.NoError(t, err)
	revision := func() (n int64) {
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT desired_revision FROM event_lab_access_syncs WHERE event_team_id = $1`, f.blueID).Scan(&n))
		return n
	}
	before := revision()
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at)
		VALUES ($1, $2, '["challenge.view"]'::jsonb, 1, now())`, page, f.eventID)
	require.NoError(t, err)
	require.Greater(t, revision(), before, "the gate asks for the access again")
	require.Empty(t, reach(), "nothing is reached until the page is confirmed")

	before = revision()
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_page_confirmations (page_id, event_id, user_id, confirmed_version, confirmed_at)
		VALUES ($1, $2, $3, 1, now())`, page, f.eventID, captain)
	require.NoError(t, err)
	require.Greater(t, revision(), before)
	require.Equal(t, open, reach())
}
