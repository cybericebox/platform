package useCase

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// An approved participant is not a manager: the «participants» banner must still reach them.
func TestAParticipantWhoIsNoManagerIsAMember(t *testing.T) {
	ctx := context.Background()
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for name, c := range map[string]struct {
		status participantModel.Status
		err    error
		want   bool
	}{
		"approved": {status: participantModel.StatusApproved, want: true},
		"pending":  {status: participantModel.StatusPending},
		"stranger": {err: pgx.ErrNoRows},
	} {
		q := postgresMocks.NewMockQuerier(gomock.NewController(t))
		q.EXPECT().GetEventManager(gomock.Any(), gomock.Any()).Return(postgres.GetEventManagerRow{}, pgx.ErrNoRows)
		q.EXPECT().GetEventParticipant(gomock.Any(), gomock.Any()).Return(postgres.EventParticipant{EventID: eventID, UserID: userID, Status: int16(c.status)}, c.err)
		got, err := isEventMember(eventManagerRepo.New(q), participantRepo.New(q))(ctx, eventID, userID)
		require.NoError(t, err, name)
		require.Equal(t, c.want, got, name)
	}
}
