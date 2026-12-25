package exercise_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/pkg/exerciseformat"
)

func TestFormatGuide_ReturnsTheTextOfTheLanguageWithAnETag(t *testing.T) {
	r := newEngine(&fakeUC{}, uuid.Must(uuid.NewV7()))
	for query, lang := range map[string]string{"": "uk", "?lang=uk": "uk", "?lang=en": "en", "?lang=de": "uk"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/exercises/format-guide"+query, nil))
		require.Equal(t, http.StatusOK, w.Code, query)
		var body struct {
			Data struct{ Version, Language, Text string }
		}
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
		assert.Equal(t, lang, body.Data.Language, query)
		assert.Equal(t, exerciseformat.Guide(lang), body.Data.Text, query)
		assert.Equal(t, exerciseformat.Version(lang), body.Data.Version, query)

		again := httptest.NewRequest(http.MethodGet, "/api/exercises/format-guide"+query, nil)
		again.Header.Set("If-None-Match", w.Header().Get("ETag"))
		cached := httptest.NewRecorder()
		r.ServeHTTP(cached, again)
		assert.Equal(t, http.StatusNotModified, cached.Code, query)
	}
}
