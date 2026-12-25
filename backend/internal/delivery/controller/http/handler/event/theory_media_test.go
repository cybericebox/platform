package event_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

var testPNG = []byte("\x89PNG\r\n\x1a\n0123456789")

type theoryMediaUC struct {
	accessContractUC
	shown bool
}

func (u *theoryMediaUC) open() (io.ReadCloser, mediaModel.File, error) {
	file := mediaModel.File{Name: "a.png", ContentType: "application/octet-stream", SizeBytes: int64(len(testPNG)), ContentHash: "abc"}
	content := struct {
		io.ReadSeeker
		io.Closer
	}{bytes.NewReader(testPNG), io.NopCloser(nil)}
	if u.shown {
		return mediaModel.Shown{ReadSeekCloser: content}, file, nil
	}
	return content, file, nil
}

func (u *theoryMediaUC) StreamPreviewFile(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	return u.open()
}

func (u *theoryMediaUC) StreamModeratorsChallengeAttachment(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	return u.open()
}

// The preview and the moderators' board show a picture of the theory inside the event site's page, and save a file.
func TestTheoryMediaIsShownInsideThePage(t *testing.T) {
	actor, event, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()).String()
	manage := "/api/events/" + event.String() + "/manage/"
	for name, url := range map[string]string{
		"preview":    manage + "participant-preview/selections/" + id + "/tasks/" + id + "/files/" + id,
		"moderators": manage + "labs/moderators/challenges/" + id + "/files/" + id,
	} {
		t.Run(name, func(t *testing.T) {
			get := func(shown bool, byteRange string) *httptest.ResponseRecorder {
				router := testEventCRUDRouter(&eventCRUDContractUC{IUseCase: &theoryMediaUC{shown: shown}}, actor)
				request := httptest.NewRequest(http.MethodGet, url, nil)
				if byteRange != "" {
					request.Header.Set("Range", byteRange)
				}
				recorder := httptest.NewRecorder()
				router.ServeHTTP(recorder, request)
				return recorder
			}
			shown := get(true, "bytes=0-3")
			require.Equal(t, http.StatusPartialContent, shown.Code)
			require.Equal(t, testPNG[:4], shown.Body.Bytes())
			require.Equal(t, "image/png", shown.Header().Get("Content-Type"))
			require.Equal(t, "inline", shown.Header().Get("Content-Disposition"))
			require.Equal(t, "same-site", shown.Header().Get("Cross-Origin-Resource-Policy"))
			require.Equal(t, "private, no-store", shown.Header().Get("Cache-Control"))

			saved := get(false, "")
			require.Equal(t, http.StatusOK, saved.Code)
			require.Contains(t, saved.Header().Get("Content-Disposition"), "attachment")
			require.NotEqual(t, "same-site", saved.Header().Get("Cross-Origin-Resource-Policy"))
		})
	}
}
