package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// vpnAccessMock is the reads one request for the personal VPN profile makes before the profile itself.
func vpnAccessMock(t *testing.T, e func(uuid.UUID) postgres.Event, gates []postgres.ListIncompleteRequiredEventFormGatesRow) (*event.EventUseCase, *postgresMocks.MockQuerier, uuid.UUID, uuid.UUID) {
	t.Helper()
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	stubParticipationModelReads(q)
	store := &recordingVPNStore{config: "wg-personal"}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, VPN: store})
	eventID, userID, teamID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	q.EXPECT().CreateEventActivity(gomock.Any(), gomock.Any()).Return(nil).AnyTimes()
	q.EXPECT().GetEventParticipant(gomock.Any(), postgres.GetEventParticipantParams{EventID: eventID, UserID: userID}).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: 2, TeamID: uuid.NullUUID{UUID: teamID, Valid: true}, CreatedAt: time.Now()}, nil)
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(e(eventID), nil)
	q.EXPECT().ListIncompleteRequiredEventFormGates(gomock.Any(), gomock.Any()).Return(gates, nil).AnyTimes()
	q.EXPECT().ListUnconfirmedEventPageGates(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().GetEventParticipantFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()
	q.EXPECT().GetEventTeamFieldsMissing(gomock.Any(), gomock.Any()).Return(int32(0), nil).AnyTimes()
	q.EXPECT().GetEventTeamStanding(gomock.Any(), gomock.Any()).Return(postgres.GetEventTeamStandingRow{}, nil).AnyTimes()
	return uc, q, eventID, userID
}

// The personal profile follows the window of the event: it stops with the finish (it can be tried before the start).
func TestOwnVPNConfigStopsWhenTheEventFinishes(t *testing.T) {
	uc, _, eventID, userID := vpnAccessMock(t, func(id uuid.UUID) postgres.Event {
		e := vpnEvent(id, true)
		e.FinishAt.Time = time.Now().Add(-time.Minute)
		e.StartAt = time.Now().Add(-2 * time.Hour)
		return e
	}, nil)
	if _, err := uc.GetOwnLabVPNConfig(context.Background(), eventID, userID); !errors.Is(err, eventModel.ErrEventRuntimeNotOpen.Err()) {
		t.Fatalf("a finished event hands out no profile: %v", err)
	}
}

// A required form that blocks lab.access (never enforced before) now holds the VPN profile back, and so does one that
// blocks the tasks.
func TestOwnVPNConfigWaitsForTheFormsThatBlockMachines(t *testing.T) {
	for _, gate := range []string{`["lab.access"]`, `["challenge.view"]`} {
		uc, _, eventID, userID := vpnAccessMock(t, func(id uuid.UUID) postgres.Event { return vpnEvent(id, true) },
			[]postgres.ListIncompleteRequiredEventFormGatesRow{{FormID: uuid.Must(uuid.NewV7()), Title: "Rules", Gates: []byte(gate)}})
		if _, err := uc.GetOwnLabVPNConfig(context.Background(), eventID, userID); !errors.Is(err, participantModel.ErrEventFormRequired.Err()) {
			t.Fatalf("gate %s: %v", gate, err)
		}
	}
}
