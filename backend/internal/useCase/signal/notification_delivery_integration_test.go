package signalUseCase_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	"github.com/cybericebox/platform/backend/internal/model/notification/emaildefaults"
	"github.com/cybericebox/platform/backend/internal/model/notification/inappdefaults"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	signalUseCase "github.com/cybericebox/platform/backend/internal/useCase/signal"
)

// silentSignals are the signals that tell nobody by design: enrolment always comes with the signal of the action that
// caused it, and a declined invitation was declined by the invitee.
var silentSignals = map[signalModel.Type]bool{
	signalModel.TypeParticipantEnrolled:           true,
	signalModel.TypeParticipantInvitationDeclined: true,
}

// Every signal the platform can publish reaches somebody: a platform default subscription, a payload the planner can
// fill and a template to write it with. A new signal without one of these fails here, not silently in production.
func TestEverySignalHasADeliveryPath(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	templates := func(table, typ string) bool {
		t.Helper()
		var n int
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT count(*) FROM `+table+` WHERE notification_type = $1 AND status = 'published'`, typ).Scan(&n))
		return n > 0
	}
	// A default may be switched off (the organizers enable it), but it must exist: with no row nothing can.
	rows, err := db.Queries.ListPlatformSignalNotificationDefaults(ctx)
	require.NoError(t, err)
	defaults := map[string][]string{}
	for _, row := range rows {
		defaults[row.SignalType] = append(defaults[row.SignalType], row.Channel)
	}
	types := signalModel.DefaultRegistry.Types()
	require.NotEmpty(t, types)
	for _, typ := range types {
		if silentSignals[typ] {
			continue
		}
		name := string(typ)
		channels := defaults[name]
		if len(channels) == 0 {
			t.Errorf("%s: no platform default subscription, nobody can be told", name)
		}
		_, filled, err := notificationTypes.FillSignalPayload(notificationTypes.NotificationType(typ), json.RawMessage(`{}`), userModel.NotificationProfile{})
		require.NoError(t, err, name)
		if !filled {
			t.Errorf("%s: the planner has no payload for it", name)
		}
		for _, channel := range channels {
			switch notificationTypes.NotificationChannel(channel) {
			case notificationTypes.NotificationChannelEmail:
				if !emaildefaults.StartupSeeded[name] && !templates("notification_email_templates", name) {
					t.Errorf("%s: no email template", name)
				}
			case notificationTypes.NotificationChannelInApp:
				if !inappdefaults.StartupSeeded[name] && !templates("notification_in_app_templates", name) {
					t.Errorf("%s: no in-app template", name)
				}
			}
		}
	}
}

type recordingDispatcher struct {
	sent map[uuid.UUID]notificationTypes.NotificationType
}

func (d *recordingDispatcher) Notify(_ context.Context, user uuid.UUID, payload notificationTypes.NotificationPayload, _ ...dispatchModel.NotifyOption) error {
	d.sent[user] = payload.NotificationType()
	return nil
}

// A message of the jury and a reminder of a form reach the one person they are addressed to.
func TestPersonalEventSignalsReachTheirSubject(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	user, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "told@delivery.test", time.Now()))
	require.NoError(t, err)
	event := uuid.Must(uuid.NewV7())
	for _, typ := range []signalModel.Type{
		signalModel.TypeParticipantFairPlayDecision, signalModel.TypeParticipantFairPlayAnswer,
		signalModel.TypeParticipantRequirementReminder, signalModel.TypeParticipantRequirementDeadlineNear, signalModel.TypeParticipantRequirementOverdue,
	} {
		dispatcher := &recordingDispatcher{sent: map[uuid.UUID]notificationTypes.NotificationType{}}
		payload, err := json.Marshal(map[string]any{"scope_event_id": event, "subject_user_id": user.ID, "event_tag": "e", "event_name": "E", "message": "m"})
		require.NoError(t, err)
		planner := signalUseCase.NewNotificationPlanner(db.Queries, signalModel.DefaultRegistry, dispatcher)
		require.NoError(t, planner.Handle(ctx, signalModel.Signal{ID: uuid.Must(uuid.NewV7()), Type: typ, Payload: payload, OccurredAt: time.Now()}))
		require.Equal(t, map[uuid.UUID]notificationTypes.NotificationType{user.ID: notificationTypes.NotificationType(typ)}, dispatcher.sent, string(typ))
	}
}
