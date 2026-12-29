package event

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
)

func TestRequiredDeliveryBlocksOnlyItsSelectedCapability(t *testing.T) {
	eventID := uuid.Must(uuid.NewV7())
	userID := uuid.Must(uuid.NewV7())
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	allowJournal(q)
	q.EXPECT().HasIncompleteRequiredEventFormDelivery(gomock.Any(), postgres.HasIncompleteRequiredEventFormDeliveryParams{
		EventID: eventID, UserID: userID, Capability: []byte(eventFormModel.CapabilityChallengeView),
	}).Return(true, nil)

	err := requireEventCapability(context.Background(), eventFormRepo.New(q), eventID, userID, eventFormModel.CapabilityChallengeView)
	if err == nil {
		t.Fatal("challenge.view was not blocked")
	}
	q.EXPECT().HasIncompleteRequiredEventFormDelivery(gomock.Any(), postgres.HasIncompleteRequiredEventFormDeliveryParams{
		EventID: eventID, UserID: userID, Capability: []byte(eventFormModel.CapabilityTeamManage),
	}).Return(false, nil)
	if err = requireEventCapability(context.Background(), eventFormRepo.New(q), eventID, userID, eventFormModel.CapabilityTeamManage); err != nil {
		t.Fatalf("unselected team.manage capability unexpectedly blocked: %v", err)
	}
}

func TestDisabledAndOptionalFormsNeverGate(t *testing.T) {
	eventID := uuid.Must(uuid.NewV7())
	userID := uuid.Must(uuid.NewV7())
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	allowJournal(q)
	q.EXPECT().HasIncompleteRequiredEventFormDelivery(gomock.Any(), postgres.HasIncompleteRequiredEventFormDeliveryParams{
		EventID: eventID, UserID: userID, Capability: []byte(eventFormModel.CapabilityChallengeView),
	}).Return(false, nil)

	err := requireEventCapability(context.Background(), eventFormRepo.New(q), eventID, userID, eventFormModel.CapabilityChallengeView)
	if err != nil {
		t.Fatalf("optional or disabled form unexpectedly blocked: %v", err)
	}
}
