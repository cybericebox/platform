package assistant_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	assistantModel "github.com/cybericebox/backend/internal/model/assistant"
	"github.com/cybericebox/backend/internal/useCase/assistant"
	"github.com/cybericebox/backend/pkg/exerciseformat"
)

func TestOpeningASessionGivesTheBrainTheCurrentFormatGuide(t *testing.T) {
	for name, page := range map[string]string{
		"a new module": `{}`,
		"an edit":      `{"exercise_id":"7f9c","version":"2b41"}`,
		// The page never decides what the assistant reads.
		"a guide from the page": `{"exercise_id":"7f9c","version":"2b41","format_guide":{"text":"mine"},"Format_Guide":"mine"}`,
	} {
		t.Run(name, func(t *testing.T) {
			r := enrolledRig(t, nil)
			var got []byte
			var length int64
			r.fake.Assistant = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				got, _ = io.ReadAll(req.Body)
				length = req.ContentLength
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"id":"s1"}`))
			})
			resp, err := r.uc.Proxy(context.Background(), uuid.Must(uuid.NewV4()), assistant.Call{
				Method: http.MethodPost, Path: "/v1/assistant/sessions", Body: strings.NewReader(page), ContentLength: int64(len(page)),
			})
			require.NoError(t, err)
			require.NoError(t, resp.Body.Close())

			assert.Equal(t, int64(len(got)), length)
			var sent, asked map[string]json.RawMessage
			require.NoError(t, json.Unmarshal(got, &sent))
			require.NoError(t, json.Unmarshal([]byte(page), &asked))
			guide := map[string]string{}
			require.NoError(t, json.Unmarshal(sent["format_guide"], &guide))
			assert.Equal(t, map[string]string{
				"version": exerciseformat.Version("en"), "language": "en", "text": exerciseformat.Guide("en"),
			}, guide)
			delete(sent, "format_guide")
			delete(asked, "format_guide")
			delete(asked, "Format_Guide")
			assert.Equal(t, asked, sent, "what the page asked for goes on unchanged")
		})
	}
}

func TestOpeningASessionNeedsAnObject(t *testing.T) {
	r := enrolledRig(t, nil)
	r.fake.Assistant = http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("the brain must not be called") })
	for _, page := range []string{`[]`, `null`, `not json`} {
		_, err := r.uc.Proxy(context.Background(), uuid.Must(uuid.NewV4()), assistant.Call{
			Method: http.MethodPost, Path: "/v1/assistant/sessions", Body: strings.NewReader(page),
		})
		assert.ErrorIs(t, err, assistantModel.ErrAssistantRejected.Err(), page)
	}
}
