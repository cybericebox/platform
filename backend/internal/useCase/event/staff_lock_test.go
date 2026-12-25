package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Every path that creates or approves a participation takes the lock of the person at the event and looks for staff
// access under it, so a grant of staff access made at the same moment cannot be missed (write skew). The tests make
// the grant appear after the first, unlocked look and before the locked one.

func signalUC(q *postgresMocks.MockQuerier) (*event.EventUseCase, *testUoW) {
	unit := &testUoW{}
	return event.NewEventUseCase(event.Dependencies{
		Repo: q, UoW: testUnitOfWorker{repo: q, unit: unit},
		SignalPublishers: func(event.IRepository) event.SignalPublisher { return &recordingSignalPublisher{} },
	}), unit
}

func TestJoinEvent_StaffGrantedAfterTheFirstLookIsRefusedUnderTheLock(t *testing.T) {
	q := newFormGateMock(gomock.NewController(t))
	uc, unit := signalUC(q)
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	expectJoinInfoEvent(q, eventID)
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).Times(2)
	first := q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(false, nil)
	lock := q.EXPECT().LockEventUserAccess(gomock.Any(), postgres.LockEventUserAccessParams{EventID: eventID, UserID: userID}).Return(nil).After(first)
	q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(true, nil).After(lock)

	_, err := uc.JoinEvent(context.Background(), eventID, userID)
	require.ErrorIs(t, err, participantModel.ErrStaffCannotParticipate.Err())
	require.False(t, unit.saved, "nothing was written")
}

func TestAcceptParticipantInvitation_StaffGrantedAfterTheInvitationIsRefusedUnderTheLock(t *testing.T) {
	for name, byOrganiser := range map[string]bool{"by the person": false, "for the person": true} {
		t.Run(name, func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			uc, unit := signalUC(q)
			eventID, userID, managerID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
			q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{
				EventID: eventID, UserID: userID, Status: 1, Invited: true, InvitedBy: uuid.NullUUID{UUID: managerID, Valid: true}, CreatedAt: time.Now(),
			}, nil)
			q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(registrationOpenEventRow(eventID), nil).AnyTimes()
			lock := q.EXPECT().LockEventUserAccess(gomock.Any(), postgres.LockEventUserAccessParams{EventID: eventID, UserID: userID}).Return(nil)
			q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).After(lock)
			q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(true, nil).After(lock)

			var err error
			if byOrganiser {
				_, err = uc.AcceptParticipantInvitationFor(context.Background(), eventID, userID, managerID)
			} else {
				_, err = uc.AcceptParticipantInvitation(context.Background(), eventID, userID)
			}
			require.ErrorIs(t, err, participantModel.ErrStaffCannotParticipate.Err())
			require.False(t, unit.saved)
		})
	}
}

func TestInviteParticipants_StaffThroughAGrantIsRefusedUnderTheLock(t *testing.T) {
	q := newFormGateMock(gomock.NewController(t))
	uc, unit := signalUC(q)
	eventID, userID, managerID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(registrationOpenEventRow(eventID), nil)
	q.EXPECT().GetUserByEmail(gomock.Any(), "helper@example.test").Return(postgres.User{ID: userID, Email: "helper@example.test", Status: "active"}, nil)
	lock := q.EXPECT().LockEventUserAccess(gomock.Any(), postgres.LockEventUserAccessParams{EventID: eventID, UserID: userID}).Return(nil)
	q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows).After(lock)
	q.EXPECT().HasLiveEventAccessGrant(gomock.Any(), gomock.Any()).Return(true, nil).After(lock)

	results, err := uc.InviteParticipants(context.Background(), eventID, managerID, []event.ParticipantInvitationInput{{Email: "helper@example.test"}}, true)
	require.NoError(t, err)
	require.Equal(t, event.InvitationCodeStaff, results[0].Code)
	require.False(t, unit.saved, "no invitation was written")
}

func TestSetEventManager_ParticipantApprovedAfterTheFirstLookIsRefusedUnderTheLock(t *testing.T) {
	q := newFormGateMock(gomock.NewController(t))
	uc, unit := signalUC(q)
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	first := q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{}, pgx.ErrNoRows)
	lock := q.EXPECT().LockEventUserAccess(gomock.Any(), postgres.LockEventUserAccessParams{EventID: eventID, UserID: userID}).Return(nil).After(first)
	q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{
		EventID: eventID, UserID: userID, Status: int16(participantModel.StatusApproved),
	}, nil).After(lock)

	_, err := uc.SetEventManager(context.Background(), eventID, event.SetEventManagerInput{UserID: userID, Role: int16(eventManagerModel.RoleManager)})
	require.ErrorIs(t, err, eventManagerModel.ErrEventManagerIsParticipant.Err())
	require.False(t, unit.saved)
}
