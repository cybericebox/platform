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

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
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
		var next *time.Time
		if moment, err := time.Parse(time.RFC3339Nano, tc.at); err == nil {
			next = &moment
		}
		wait, held := holdFor(tc.at, next, now)
		if held != tc.held || (held && wait <= 0) {
			t.Errorf("%s: %v %v", name, wait, held)
		}
	}
	soon := now.Add(3 * time.Second)
	other := soon.Add(time.Millisecond)
	for name, next := range map[string]*time.Time{"the read changes at no moment": nil, "at another one": &other} {
		if _, held := holdFor(soon.Format(time.RFC3339Nano), next, now); held {
			t.Errorf("%s: held", name)
		}
	}
	// The wait ends past the moment, never before it.
	second := now.Add(time.Second)
	if wait, _ := holdFor(second.Format(time.RFC3339Nano), &second, now); wait < time.Second {
		t.Fatalf("the read would come early: %v", wait)
	}
}

// heldRead serves one read of a page that changes at next, asked for the moment at.
func heldRead(t *testing.T, ctx context.Context, at time.Time, next *time.Time) (status int, reads []time.Time) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	h := NewEventSelfAPIHandler(fakeUseCase{page: func(context.Context, uuid.UUID, string, eventUseCase.ContentAccess) (eventUseCase.PublicEventPageView, error) {
		reads = append(reads, time.Now())
		return eventUseCase.PublicEventPageView{Page: eventUseCase.EventPageView{Visibility: eventContentModel.PageVisibilityPublic}, NextChangeAt: next}, nil
	}}, nil)
	router := gin.New()
	router.GET("/api/events/:id/content/pages/:slug", h.publicPage)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet,
		"/api/events/"+uuid.Must(uuid.NewV7()).String()+"/content/pages/rules?at="+at.UTC().Format(time.RFC3339Nano), nil).WithContext(ctx))
	return recorder.Code, reads
}

// The answer of a held read is made after the moment, never before it.
func TestPublicPageIsHeldUntilItsMoment(t *testing.T) {
	at := time.Now().Add(700 * time.Millisecond).UTC()
	status, reads := heldRead(t, context.Background(), at, &at)

	require.Equal(t, http.StatusOK, status)
	require.False(t, time.Now().Before(at), "answered before its moment")
	require.Len(t, reads, 2, "checked before the wait, read after it")
	require.False(t, reads[1].Before(at), "read before its moment")
}

func TestPageWithoutAChangeAtTheMomentIsAnsweredAtOnce(t *testing.T) {
	at := time.Now().Add(5 * time.Second).UTC()
	status, reads := heldRead(t, context.Background(), at, nil)

	require.Equal(t, http.StatusOK, status)
	require.True(t, time.Now().Before(at), "waited for a moment the page does not have")
	require.Len(t, reads, 1)
}

func TestHeldReadEndsWhenTheServerStops(t *testing.T) {
	at := time.Now().Add(5 * time.Second).UTC()
	stopping := make(chan struct{})
	close(stopping)
	status, _ := heldRead(t, middleware.WithStopping(context.Background(), stopping), at, &at)

	require.Equal(t, http.StatusOK, status)
	require.True(t, time.Now().Before(at))
}

func TestHeldReadEndsWhenTheReaderLeaves(t *testing.T) {
	at := time.Now().Add(5 * time.Second).UTC()
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	_, reads := heldRead(t, ctx, at, &at)

	require.True(t, time.Now().Before(at))
	require.Len(t, reads, 1)
}
