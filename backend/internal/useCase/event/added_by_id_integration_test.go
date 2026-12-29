package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A check names what would fail and writes nothing; a person named by id is added without their address in any answer.
func TestAddingByIDAndCheckingFirst(t *testing.T) {
	f := newToolsFixture(t)
	ctx := context.Background()
	add := func(in ...event.ParticipantInvitationInput) []event.ParticipantInvitationResult {
		t.Helper()
		results, err := f.uc.InviteParticipants(ctx, f.eventID, f.ownerID, in, false)
		require.NoError(t, err)
		return results
	}
	accounts := func() int { return f.count(t, `SELECT count(*) FROM users`) }
	seats := func() int {
		return f.count(t, `SELECT count(*) FROM event_participants WHERE event_id = $1`, f.eventID)
	}

	known := add(event.ParticipantInvitationInput{Email: "known@ids.test"})[0]
	require.True(t, known.Pending, "a new address has no account yet")
	before, taken := accounts(), seats()

	checked := add(
		event.ParticipantInvitationInput{Email: "new@ids.test", DryRun: true},
		event.ParticipantInvitationInput{UserID: known.UserID, DryRun: true},
	)
	require.Empty(t, checked[0].Code)
	require.Equal(t, uuid.Nil, checked[0].UserID, "a check names no account")
	require.False(t, checked[0].Pending)
	require.NotEmpty(t, checked[1].Code, "already takes part")
	require.Empty(t, checked[1].Email)
	require.Equal(t, before, accounts())
	require.Equal(t, taken, seats())

	_, err := f.db.Pool.Exec(ctx, `DELETE FROM event_participants WHERE event_id = $1 AND user_id = $2`, f.eventID, known.UserID)
	require.NoError(t, err)
	byID := add(event.ParticipantInvitationInput{UserID: known.UserID})[0]
	require.Empty(t, byID.Code)
	require.Empty(t, byID.Email)
	require.Equal(t, known.UserID, byID.UserID)

	unknown := add(event.ParticipantInvitationInput{UserID: uuid.Must(uuid.NewV7())})[0]
	require.NotEmpty(t, unknown.Code)

	// the same in a team: the captain may be named by id; who still has to answer is named as the request named them
	team := func(name, mate string) []event.BatchTeamInput {
		return []event.BatchTeamInput{{Name: name, CaptainUserID: known.UserID, Members: []event.BatchTeamMemberInput{{UserID: known.UserID}, {Email: mate}}}}
	}
	result, err := f.uc.CreateManagedTeams(ctx, f.eventID, f.ownerID, team("Beta", "mate@ids.test"), false, false)
	require.NoError(t, err)
	require.Empty(t, result.Issues)
	require.Equal(t, []string{"mate@ids.test"}, result.PendingEmails)

	// a problem of a person named by id points at the id
	result, err = f.uc.CreateManagedTeams(ctx, f.eventID, f.ownerID, team("Gamma", "other@ids.test"), true, false)
	require.NoError(t, err)
	require.NotEmpty(t, result.Issues)
	require.Equal(t, known.UserID, result.Issues[0].UserID)
	require.Empty(t, result.Issues[0].Email, "the address of a person named by id stays with the server")
}
