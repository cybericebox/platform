package inAppUseCase_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	inAppUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/channels/inapp"
	"github.com/cybericebox/platform/backend/pkg/tools"
)

// The message is rendered twice with the same variables; a template without English text stores none.
func TestInAppHandler_Handle_BothLanguages(t *testing.T) {
	cases := map[string]struct {
		template        postgres.NotificationInAppTemplate
		title, body     string
		titleEn, bodyEn string
	}{
		"both": {
			postgres.NotificationInAppTemplate{Title: "Роль {{.role_name}}", Body: "{{.event_name}}", TitleEn: "Role {{.role_name}}", BodyEn: "At {{.event_name}}", Surface: "inbox"},
			"Роль " + usertext.RoleModerator, "CTF", "Role moderator", "At CTF",
		},
		"no English": {
			postgres.NotificationInAppTemplate{Title: "Роль {{.role_name}}", Body: "{{.event_name}}", Surface: "inbox"},
			"Роль " + usertext.RoleModerator, "CTF", "", "",
		},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			repo := postgresMocks.NewMockQuerier(gomock.NewController(t))
			repo.EXPECT().GetPublishedInAppTemplate(gomock.Any(), gomock.Any()).Return(c.template, nil)
			repo.EXPECT().CreateInApp(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, arg postgres.CreateInAppParams) error {
				require.Equal(t, []string{c.title, c.body, c.titleEn, c.bodyEn}, []string{arg.Title, arg.Body, arg.TitleEn, arg.BodyEn})
				return nil
			})
			vars := map[string]any{"role_name": usertext.RoleModerator, "event_name": "CTF"}
			require.NoError(t, inAppUseCase.NewHandler(repo).Handle(context.Background(), userModel.User{ID: tools.NewUUIDv7()}, notificationTypes.NotificationTypeFlagAccepted, vars, nil))
		})
	}
}
