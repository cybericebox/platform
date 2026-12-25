package inAppUseCase_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	inAppModel "github.com/cybericebox/platform/backend/internal/model/notification/inapp"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	inAppUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/channels/inapp"
)

// The English text is checked like the Ukrainian one: only the variables of the type.
func TestCreateInAppTemplate_ChecksTheEnglishVariables(t *testing.T) {
	uc := inAppUseCase.NewNotificationInAppTemplateUseCase(postgresMocks.NewMockQuerier(gomock.NewController(t)))
	for _, in := range []inAppModel.CreateTemplateInput{{TitleEn: "{{.nope}}"}, {BodyEn: "{{.nope}}"}} {
		in.NotificationType, in.Title, in.Body = string(notificationTypes.NotificationTypeFlagAccepted), "Т", "Т"
		_, err := uc.CreateInAppTemplate(context.Background(), in)
		require.ErrorIs(t, err, notificationModel.ErrInvalidTemplateVariables.Err())
	}
}
