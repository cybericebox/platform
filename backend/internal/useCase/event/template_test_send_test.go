package event_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A test send goes to the caller only; the given variables change the sample values, never who gets it or from where.
func TestSendEventInAppTemplateTest(t *testing.T) {
	now := time.Now().UTC()
	eventID, actor, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	const typ = "participant.approval_registration.approved"
	own := inAppRow(typ, notificationModel.TemplateStatusDraft, &eventID, now)
	foreign := inAppRow(typ, notificationModel.TemplateStatusDraft, &other, now)

	q := newFormGateMock(gomock.NewController(t))
	notifier := &invitationNotifier{}
	uc := event.NewEventUseCase(event.Dependencies{Repo: q, UoW: testUnitOfWorker{repo: q, unit: &testUoW{}}, EventDomain: "example.test"})
	uc.SetInvitationNotifier(notifier)
	q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(postgres.Event{ID: eventID, Tag: "ctf", Name: "CTF", LifecycleConfigured: true}, nil).AnyTimes()
	q.EXPECT().GetInAppTemplate(gomock.Any(), foreign.ID).Return(foreign, nil)

	_, err := uc.SendEventInAppTemplateTest(context.Background(), eventID, foreign.ID, actor, nil)
	require.ErrorIs(t, err, notificationModel.ErrTemplateNotFound.Err())
	require.Equal(t, uuid.Nil, notifier.userID, "nothing is sent for a template of another event")

	q.EXPECT().GetInAppTemplate(gomock.Any(), own.ID).Return(own, nil)
	q.EXPECT().GetUserByID(gomock.Any(), actor).Return(postgres.User{ID: actor, Email: "me@example.test"}, nil)
	var named string
	for _, d := range notificationTypes.Descriptors(typ) {
		if !strings.HasPrefix(d.Name, "event_") && !strings.HasPrefix(d.Name, "user_") && d.Name != "scope_event_id" {
			named = d.Name
			break
		}
	}
	to, err := uc.SendEventInAppTemplateTest(context.Background(), eventID, own.ID, actor,
		map[string]string{named: "sample", "user_email": "else@example.test", "event_name": "Other", "scope_event_id": other.String(), "unknown": "x"})
	require.NoError(t, err)
	require.Equal(t, "me@example.test", to)
	require.Equal(t, actor, notifier.userID)
	require.Equal(t, eventID, *notifier.opts.ScopeEventID)
	require.Equal(t, own.ID, *notifier.opts.TemplateID)
	require.Equal(t, []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelInApp}, notifier.opts.OverrideChannels)
	require.Equal(t, "me@example.test", notifier.vars["user_email"])
	require.Equal(t, "CTF", notifier.vars["event_name"])
	require.Equal(t, eventID.String(), notifier.vars["scope_event_id"])
	require.NotContains(t, notifier.vars, "unknown")
	if named != "" {
		require.Equal(t, "sample", notifier.vars[named])
	}
}
