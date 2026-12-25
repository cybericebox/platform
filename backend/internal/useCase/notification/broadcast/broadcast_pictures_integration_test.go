package broadcastUseCase_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/emailTemplateRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	broadcastModel "github.com/cybericebox/platform/backend/internal/model/notification/broadcast"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/media"
	broadcastUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/broadcast"
	emailUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/channels/email"
	"github.com/cybericebox/platform/backend/pkg/worker"
)

// The picture of a saved template outlives the email template it was taken from: another sender of the same scope may
// still send it, a sender of another scope may not.
func TestBroadcast_SavedTemplatePictureIsSendableInItsScopeOnly(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	images := emailTemplateRepo.New(db.Queries)
	uc := broadcastUseCase.NewNotificationBroadcastUseCase(broadcastUseCase.Dependencies{
		Repo:     db.Queries,
		Images:   emailUseCase.NewBroadcastImages(media.NewMediaUseCase(media.Dependencies{Repo: db.Queries}), images, images),
		Enqueuer: worker.NewEnqueuer(),
	})
	author := seedUser(t, db, "author@test.test", "Ada", "Author")
	sender := seedUser(t, db, "sender@test.test", "Sam", "Sender")
	picture := func(owner uuid.UUID, hash string) uuid.UUID {
		row, err := db.Queries.CreateFile(ctx, postgres.CreateFileParams{
			ID: uuid.Must(uuid.NewV7()), Name: "p.png", ContentType: "image/png", SizeBytes: 3, ContentHash: hash,
			CreatedAt: time.Now(), CreatedBy: uuid.NullUUID{UUID: owner, Valid: true},
		})
		require.NoError(t, err)
		return row.ID
	}
	content := func(id uuid.UUID) broadcastModel.Content {
		return broadcastModel.Content{
			Channels:  []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelEmail},
			Subject:   "News",
			EmailBody: json.RawMessage(`[{"type":"image","file_id":"` + id.String() + `"}]`),
		}
	}
	send := func(scope *uuid.UUID, id uuid.UUID) error {
		// Nobody to reach: a send that passes the picture check stops right after it.
		audience := broadcastModel.Audience{Kind: broadcastModel.KindUsers, UserIDs: []uuid.UUID{uuid.Must(uuid.NewV7())}}
		if scope != nil {
			audience = broadcastModel.Audience{Kind: broadcastModel.KindApproved}
		}
		_, err := uc.SendBroadcast(ctx, broadcastUseCase.SendInput{ScopeEventID: scope, ActorID: sender, Content: content(id), Audience: audience})
		return err
	}
	passes := func(err error) bool { return notificationModel.ErrBroadcastNoRecipients.Err().Is(err) }
	refused := func(err error) bool { return notificationModel.ErrTemplateImageInvalid.Err().Is(err) }

	platformPicture := picture(author, "platform-picture")
	require.True(t, refused(send(nil, platformPicture)), "another person's upload that nothing saved uses")
	_, err := uc.CreateBroadcastTemplate(ctx, nil, author, broadcastModel.TemplateInput{Name: "News", Content: content(platformPicture)})
	require.NoError(t, err)
	err = send(nil, platformPicture)
	require.True(t, passes(err), "err = %v", err)

	seedEvent := func(tag string) uuid.UUID {
		e, err := eventModel.NewEvent(tag, "Event "+tag, time.Now(), time.Now().Add(time.Hour), author, time.Now())
		require.NoError(t, err)
		created, err := eventRepo.New(db.Queries).Create(ctx, e)
		require.NoError(t, err)
		return created.ID
	}
	event, other := seedEvent("pictures"), seedEvent("elsewhere")
	require.True(t, refused(send(&event, platformPicture)), "a platform saved template does not open its picture to events")

	// The event's own saved template: stored directly, as its email template is gone too.
	eventPicture := picture(author, "event-picture")
	_, err = db.Queries.CreateNotificationBroadcastTemplate(ctx, postgres.CreateNotificationBroadcastTemplateParams{
		ID: uuid.Must(uuid.NewV7()), ScopeEventID: uuid.NullUUID{UUID: event, Valid: true}, Name: "Event news",
		Channels: []string{"email"}, EmailBody: content(eventPicture).EmailBody, EmailStyling: []byte("{}"),
		RefType: "notification_broadcast_template", FileIds: []uuid.UUID{eventPicture},
	})
	require.NoError(t, err)
	err = send(&event, eventPicture)
	require.True(t, passes(err), "err = %v", err)
	require.True(t, refused(send(&other, eventPicture)), "a file of another event stays refused")
	require.True(t, refused(send(nil, eventPicture)), "and the platform does not see it")
}
