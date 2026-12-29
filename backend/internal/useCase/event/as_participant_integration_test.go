package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// organiser is the event owner looking at the event as a participant.
func (f *flagAttemptFixture) organiser(t *testing.T) context.Context {
	t.Helper()
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
	ctx, err := f.uc.AsOrganisersTeam(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	_, marked := participantModel.HiddenTeamOf(ctx, f.eventID, f.ownerID)
	require.True(t, marked)
	return ctx
}

func (f *flagAttemptFixture) submitAsOrganiser(ctx context.Context, answer string) (event.SubmitChallengeResult, error) {
	return f.uc.SubmitChallenge(ctx, f.eventID, f.ownerID, f.staticChallenge, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
}

func TestAsParticipantNeedsThePreviewRight(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
	for _, userID := range []uuid.UUID{f.captainID, uuid.Must(uuid.NewV7())} {
		got, err := f.uc.AsOrganisersTeam(ctx, f.eventID, userID)
		require.NoError(t, err)
		_, marked := participantModel.HiddenTeamOf(got, f.eventID, userID)
		require.False(t, marked)
	}
	// The mark is for one person on one event only.
	_, marked := participantModel.HiddenTeamOf(f.organiser(t), f.eventID, f.captainID)
	require.False(t, marked)
}

func TestAsParticipantPlaysForTheHiddenTeam(t *testing.T) {
	f := newFlagAttemptFixture(t)
	org := f.organiser(t)
	teamID, _ := participantModel.HiddenTeamOf(org, f.eventID, f.ownerID)

	join, err := f.uc.GetJoinInfo(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, participantModel.StatusApproved, join.Status)
	require.Equal(t, &teamID, join.TeamID)
	require.True(t, join.Staff)
	info, err := f.uc.GetApprovedParticipantInfo(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.True(t, info.Staff)
	theirs, err := f.uc.GetJoinInfo(context.Background(), f.eventID, f.captainID)
	require.NoError(t, err)
	require.False(t, theirs.Staff)

	team, err := f.uc.GetOwnTeam(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, teamID, team.ID)
	require.Empty(t, team.JoinCode)
	require.Equal(t, participantModel.TeamRoleMember, team.Role)
	members, err := f.uc.ListOwnTeamMembers(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Len(t, members, 1)
	require.True(t, members[0].Own)

	board, err := f.uc.ListOwnBoard(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.NotEmpty(t, board.Challenges)

	result, err := f.submitAsOrganiser(org, "ICE{wrong}")
	require.NoError(t, err)
	require.False(t, result.Correct)
	before := f.board(t)
	var flag string
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT expected_flag FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, teamID, f.staticChallenge).Scan(&flag))
	result, err = f.submitAsOrganiser(org, flag)
	require.NoError(t, err)
	require.True(t, result.Correct)

	// The participants see nothing of it.
	after := f.board(t)
	require.Equal(t, before.Challenges[0].SolveCount, after.Challenges[0].SolveCount)
	require.Equal(t, before.Challenges[0].Points, after.Challenges[0].Points)
	require.Equal(t, before.Challenges[0].LastAnswer, after.Challenges[0].LastAnswer)
	solves, err := f.uc.ListChallengeSolves(context.Background(), f.eventID, f.captainID, f.staticChallenge, uuid.Nil, 30)
	require.NoError(t, err)
	require.Empty(t, solves.Items)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_participants WHERE event_id = $1 AND user_id = $2`, f.eventID, f.ownerID))

	stats, err := f.uc.GetParticipationStats(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.EqualValues(t, 1, stats.Solved)
	require.Positive(t, stats.Points)
	require.Zero(t, stats.Rank)
	require.Equal(t, f.ownerID, stats.Me.UserID)

	own, err := f.uc.ListChallengeSolves(org, f.eventID, f.ownerID, f.staticChallenge, uuid.Nil, 30)
	require.NoError(t, err)
	require.Len(t, own.Items, 1)
	require.True(t, own.Items[0].Own && own.Items[0].Hidden, "the organisers are told their team is hidden")
	_, err = f.uc.GetOwnTeamResults(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	viewer, err := f.uc.RunViewer(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.True(t, viewer)
	watched, err := f.uc.ViewerTeam(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, teamID, watched)
}

func TestAsParticipantIsHeldByTheRulesOfParticipants(t *testing.T) {
	cases := map[string]func(t *testing.T, f *flagAttemptFixture){
		"before the start": func(t *testing.T, f *flagAttemptFixture) { f.shiftLifecycle(t, time.Hour, 3*time.Hour) },
		"after the end":    func(t *testing.T, f *flagAttemptFixture) { f.shiftLifecycle(t, -3*time.Hour, -time.Hour) },
		"not shown": func(t *testing.T, f *flagAttemptFixture) {
			f.setPlace(t, int16(eventExerciseModel.OpenNotChosen), nil, nil, nil)
		},
	}
	for name, arrange := range cases {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			org := f.organiser(t)
			arrange(t, f)

			_, participantErr := f.submit("ICE{right}")
			require.Error(t, participantErr)
			_, organiserErr := f.submitAsOrganiser(org, "ICE{right}")
			require.EqualError(t, organiserErr, participantErr.Error())

			theirs, participantErr := f.uc.ListOwnBoard(context.Background(), f.eventID, f.captainID)
			own, organiserErr := f.uc.ListOwnBoard(org, f.eventID, f.ownerID)
			if participantErr != nil {
				require.EqualError(t, organiserErr, participantErr.Error())
				require.NotErrorIs(t, participantErr, eventModel.ErrEventNotFound.Err())
				return
			}
			require.NoError(t, organiserErr)
			require.Len(t, own.Challenges, len(theirs.Challenges))
			require.Len(t, own.BigTasks, len(theirs.BigTasks))
		})
	}
}

// A table hidden by the settings is read by the organisers, marked; the freeze holds for them as for participants.
func TestAsParticipantReadsAHiddenTableFrozen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	org := f.organiser(t)
	// hidden from participants, and frozen since before now
	f.run(t, `UPDATE event_configs SET scoreboard_visibility = 0, results_freeze_enabled = true, results_freeze_minutes = 600 WHERE event_id = $1`, f.eventID)

	_, err := f.uc.GetResultsSnapshot(context.Background(), f.eventID, event.ResultsAccess{UserID: &f.captainID}, false)
	require.Error(t, err, "participants are not shown the table")
	view, err := f.uc.GetResultsSnapshot(org, f.eventID, event.ResultsAccess{UserID: &f.ownerID}, false)
	require.NoError(t, err)
	require.True(t, view.HiddenFromParticipants)
	require.True(t, view.Freeze.Applied)
	stats, err := f.uc.GetParticipationStats(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.True(t, stats.Freeze, "the organisers' own page says the table is frozen")
	info, err := f.uc.GetApprovedParticipantInfo(org, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.True(t, info.ResultsFrozen)
	theirs, err := f.uc.GetApprovedParticipantInfo(context.Background(), f.eventID, f.captainID)
	require.NoError(t, err)
	require.False(t, theirs.ResultsFrozen, "nothing is told of a table that is not shown")
}
