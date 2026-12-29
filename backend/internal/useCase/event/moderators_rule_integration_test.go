package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// signedIn is the context of a request of the person to a route of manage/.
func (f *standFixture) signedIn(userID uuid.UUID) context.Context {
	return f.signedInFrom(context.Background(), userID)
}

// signedInFrom keeps the deadline of the parent context.
func (f *standFixture) signedInFrom(parent context.Context, userID uuid.UUID) context.Context {
	ctx := rights.WithChecker(parent, rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
	return rbac.ContextWithCurrentUserSession(ctx, rbac.Claims{UserID: userID})
}

func TestOrganiserRoutesFollowTheRuleOfParticipants(t *testing.T) {
	send := func(f *flagAttemptFixture, userID uuid.UUID) error {
		_, err := f.uc.SubmitModeratorsChallenge(f.signedIn(userID), f.eventID, userID, f.staticChallenge,
			event.SubmitChallengeInput{Answer: "ICE{wrong}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
		return err
	}
	f := newFlagAttemptFixture(t)
	board, err := f.uc.ListModeratorsBoard(f.signedIn(f.ownerID), f.eventID)
	require.NoError(t, err)
	require.NotEmpty(t, board)
	require.NoError(t, send(f, f.ownerID))

	// The right to solve as the team without the right to see as a participant opens nothing.
	labs := f.roleOfEvent(t, "labs_only", rights.EventLabsModteam)
	_, err = f.uc.ListModeratorsBoard(f.signedIn(labs), f.eventID)
	require.ErrorIs(t, err, eventManagerModel.ErrEventManagementForbidden.Err())
	require.ErrorIs(t, send(f, labs), eventManagerModel.ErrEventManagementForbidden.Err())

	shut := map[string]func(t *testing.T, f *flagAttemptFixture){
		"before the start": func(t *testing.T, f *flagAttemptFixture) { f.shiftLifecycle(t, time.Hour, 3*time.Hour) },
		"after the end":    func(t *testing.T, f *flagAttemptFixture) { f.shiftLifecycle(t, -3*time.Hour, -time.Hour) },
		"not shown": func(t *testing.T, f *flagAttemptFixture) {
			f.setPlace(t, int16(eventExerciseModel.OpenNotChosen), nil, nil, nil)
		},
	}
	for name, arrange := range shut {
		t.Run(name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			arrange(t, f)
			_, participantErr := f.submit("ICE{wrong}")
			require.Error(t, participantErr)
			require.EqualError(t, send(f, f.ownerID), participantErr.Error())
			theirs, participantErr := f.uc.ListOwnChallenges(context.Background(), f.eventID, f.captainID)
			own, err := f.uc.ListModeratorsBoard(f.signedIn(f.ownerID), f.eventID)
			require.NoError(t, err)
			if participantErr != nil {
				require.Empty(t, own)
			} else {
				require.Len(t, own, len(theirs))
			}
		})
	}
}
