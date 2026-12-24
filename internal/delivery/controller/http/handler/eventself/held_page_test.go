package eventself

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

func TestHoldFor(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	for name, tc := range map[string]struct {
		at   string
		held bool
	}{
		"a moment just ahead": {now.Add(3 * time.Second).Format(time.RFC3339Nano), true},
		"the longest wait":    {now.Add(MaxContentHold).Format(time.RFC3339Nano), true},
		"too far ahead":       {now.Add(MaxContentHold + time.Second).Format(time.RFC3339Nano), false},
		"passed":              {now.Add(-time.Second).Format(time.RFC3339Nano), false},
		"not a moment":        {"soon", false},
		"none":                {"", false},
	} {
		wait, held := holdFor(tc.at, now)
		if held != tc.held || (held && wait <= 0) {
			t.Errorf("%s: %v %v", name, wait, held)
		}
	}
	// The wait ends past the moment, never before it.
	if wait, _ := holdFor(now.Add(time.Second).Format(time.RFC3339Nano), now); wait < time.Second {
		t.Fatalf("the read would come early: %v", wait)
	}
}

// The answer of a held read is made after the moment, never before it.
func TestPublicPageIsHeldUntilItsMoment(t *testing.T) {
	gin.SetMode(gin.TestMode)
	at := time.Now().Add(700 * time.Millisecond)
	var reads []time.Time
	h := NewEventSelfAPIHandler(fakeUseCase{page: func(context.Context, uuid.UUID, string, eventUseCase.ContentAccess) (eventUseCase.PublicEventPageView, error) {
		reads = append(reads, time.Now())
		return eventUseCase.PublicEventPageView{Page: eventUseCase.EventPageView{Visibility: eventContentModel.PageVisibilityPublic}}, nil
	}}, nil)
	router := gin.New()
	router.GET("/api/events/:id/content/pages/:slug", h.publicPage)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet,
		"/api/events/"+uuid.Must(uuid.NewV7()).String()+"/content/pages/rules?at="+at.UTC().Format(time.RFC3339Nano), nil))

	require.Equal(t, http.StatusOK, recorder.Code)
	require.False(t, time.Now().Before(at), "answered before its moment")
	require.Len(t, reads, 2, "checked before the wait, read after it")
	require.False(t, reads[1].Before(at), "read before its moment")
}
