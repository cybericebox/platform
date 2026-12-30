package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An added person takes part at once, counts as not answered until they come in to the running event, and may give the place up until then.
func TestAddedPersonTakesPartAtOnceAndMayGiveThePlaceUpUntilTheyComeIn(t *testing.T) {
	f := newToolsFixture(t)
	ctx := context.Background()
	teamID, _ := f.newTeam(t, "Alpha")
	add := func(email string) event.ParticipantInvitationResult {
		t.Helper()
		results, err := f.uc.InviteTeamMembers(ctx, f.eventID, teamID, f.ownerID, []event.ParticipantInvitationInput{{Email: email}}, false)
		require.NoError(t, err)
		require.Empty(t, results[0].Code)
		return results[0]
	}
	kinds := func() (participants, invitations int64) {
		t.Helper()
		res, err := f.uc.ListParticipants(ctx, event.ListParticipantsFilter{EventID: f.eventID, PageSize: 50})
		require.NoError(t, err)
		return res.Counts.Participants, res.Counts.Invitations
	}

	first := add("first@tools.test")
	team, _, status := f.placement(t, first.UserID)
	require.Equal(t, teamID, *team)
	require.EqualValues(t, participantModel.StatusApproved, status)
	require.Equal(t, 2, f.memberCount(t, teamID))
	require.Contains(t, f.notifier.vars["invite_url"], "/setup/?token=")
	participants, invitations := kinds()
	require.EqualValues(t, 2, participants)
	require.EqualValues(t, 1, invitations, "not answered yet")

	// the old accept still answers with success
	view, err := f.uc.AcceptParticipantInvitation(ctx, f.eventID, first.UserID)
	require.NoError(t, err)
	require.Equal(t, participantModel.StatusApproved, view.Status)

	// «I will not take part»
	require.NoError(t, f.uc.DeclineParticipantInvitation(ctx, f.eventID, first.UserID))
	require.Equal(t, 1, f.memberCount(t, teamID))
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_participants WHERE event_id = $1 AND user_id = $2`, f.eventID, first.UserID))

	// with nothing to agree with, looking before the start is not an answer: the place can still be given up
	looked := add("looked@tools.test")
	for range 2 {
		info, err := f.uc.GetJoinInfo(ctx, f.eventID, looked.UserID)
		require.NoError(t, err)
		require.True(t, info.CanWithdraw)
	}
	require.NoError(t, f.uc.DeclineParticipantInvitation(ctx, f.eventID, looked.UserID), "what the button promises works")

	// coming in once the event runs is the answer: from then on neither side takes it back as an invitation
	second := add("second@tools.test")
	f.started(t)
	info, err := f.uc.GetJoinInfo(ctx, f.eventID, second.UserID)
	require.NoError(t, err)
	require.False(t, info.CanWithdraw)
	require.ErrorIs(t, f.uc.DeclineParticipantInvitation(ctx, f.eventID, second.UserID), participantModel.ErrInvitationRequired.Err())
	require.ErrorIs(t, f.uc.RevokeParticipantInvitation(ctx, f.eventID, second.UserID, f.ownerID), participantModel.ErrInvitationRequired.Err())
	_, invitations = kinds()
	require.Zero(t, invitations)

	// a team has its size limit for added people too
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_configs SET max_team_size = 2 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	over, err := f.uc.InviteTeamMembers(ctx, f.eventID, teamID, f.ownerID, []event.ParticipantInvitationInput{{Email: "over@tools.test"}}, true)
	require.NoError(t, err)
	require.NotEmpty(t, over[0].Code)
	require.Equal(t, 2, f.memberCount(t, teamID))
}

// With rules, the agreement is the answer: before it the place can still be given up, even once the event runs.
func TestAnAddedPersonAnswersByAgreeingWithTheRules(t *testing.T) {
	f := newToolsFixture(t)
	ctx := context.Background()
	teamID, _ := f.newTeam(t, "Alpha")
	pageID := uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
		VALUES ($1, $2, 'rules', 'Rules', '{}', 0, 0, 0, now(), now(), now())`, pageID, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at) VALUES ($1, $2, '["task.submit"]', 1, now())`, pageID, f.eventID)
	require.NoError(t, err)
	results, err := f.uc.InviteTeamMembers(ctx, f.eventID, teamID, f.ownerID, []event.ParticipantInvitationInput{{Email: "rules@tools.test"}}, true)
	require.NoError(t, err)
	person := results[0].UserID
	f.started(t)

	info, err := f.uc.GetJoinInfo(ctx, f.eventID, person)
	require.NoError(t, err)
	require.True(t, info.CanWithdraw, "the rules still wait")

	require.NoError(t, f.uc.ConfirmEventPage(ctx, f.eventID, person, "rules"))
	info, err = f.uc.GetJoinInfo(ctx, f.eventID, person)
	require.NoError(t, err)
	require.False(t, info.CanWithdraw)
}
