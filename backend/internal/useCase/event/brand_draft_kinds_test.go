package event_test

import (
	"bytes"
	"context"
	"io"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type refTypeMediaFake struct {
	brandMediaFake
	refType string
}

func (m *refTypeMediaFake) UploadPublicImage(ctx context.Context, refType, name, contentType string, r io.Reader, by uuid.UUID) (mediaModel.File, error) {
	m.refType = refType
	return m.brandMediaFake.UploadPublicImage(ctx, refType, name, contentType, r, by)
}

func TestEveryBrandDraftKindIsUploaded(t *testing.T) {
	ctx := context.Background()
	eventID, actor, fileID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for kind, refType := range map[string]string{
		"logo":    mediaModel.RefTypeEventLogo,
		"favicon": mediaModel.RefTypeEventFavicon,
		"preview": mediaModel.RefTypeEventPreviewPicture,
	} {
		t.Run(kind, func(t *testing.T) {
			q := newFormGateMock(gomock.NewController(t))
			q.EXPECT().GetEventByID(gomock.Any(), eventID).Return(startedEvent(eventID, time.Now()), nil).AnyTimes()
			media := &refTypeMediaFake{brandMediaFake: brandMediaFake{file: mediaModel.File{ID: fileID}}}
			u := event.NewEventUseCase(event.Dependencies{Repo: q, BrandMedia: media})
			png := realPNG(kind)
			id, err := u.UploadEventBrandDraft(ctx, eventID, actor, kind, bytes.NewReader(png), int64(len(png)))
			require.NoError(t, err)
			require.Equal(t, fileID, id)
			require.Equal(t, refType, media.refType)
			require.Equal(t, "event-brand-draft:"+eventID.String()+":"+kind, media.file.Name)
		})
	}
}
