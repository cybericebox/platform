package signalUseCase

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
)

// Who accepted an invitation themselves gets no inbox notice of it; who was added by an organiser does.
func TestAcceptedInvitationIsToldOnlyToWhoWasAdded(t *testing.T) {
	both := []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelEmail, notificationTypes.NotificationChannelInApp}
	person, organiser := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	own := (&signalModel.ParticipantPayload{SubjectUserID: person}).Routing()
	added := (&signalModel.ParticipantPayload{SubjectUserID: person, ActorUserID: organiser}).Routing()

	require.Equal(t, both[:1], channelsOf(signalModel.TypeParticipantInvitationAccepted, own, both))
	require.Equal(t, both, channelsOf(signalModel.TypeParticipantInvitationAccepted, added, both))
	require.Equal(t, both, channelsOf(signalModel.TypeParticipantInvitationRevoked, own, both))
}
