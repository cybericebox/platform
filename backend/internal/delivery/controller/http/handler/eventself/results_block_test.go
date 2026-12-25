package eventself

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func resultsRequest(t *testing.T, target string) (*gin.Context, uuid.UUID, *httptest.ResponseRecorder) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	eventID := uuid.Must(uuid.NewV7())
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest(http.MethodGet, target, nil)
	ctx.Params = gin.Params{{Key: "id", Value: eventID.String()}}
	return ctx, eventID, recorder
}

// A reader names the results block they read through; nothing else widens what they read.
func TestResultsAccessTakesTheBlockOfAPageReader(t *testing.T) {
	ctx, eventID, _ := resultsRequest(t, "/api/events/x/results?page=final&block=b1")
	access := resultsAccess(ctx, eventID)
	if access.Screen || access.Role != rbac.RolePublic || access.Block == nil || access.Block.Slug != "final" || access.Block.BlockID != "b1" {
		t.Fatalf("access = %+v", access)
	}
	for _, target := range []string{"/api/events/x/results", "/api/events/x/results?page=final", "/api/events/x/results?block=b1"} {
		ctx, eventID, _ = resultsRequest(t, target)
		if access = resultsAccess(ctx, eventID); access.Block != nil {
			t.Fatalf("%s: half a reference is no reference: %+v", target, access.Block)
		}
	}
}

// The block of a screen link is its own screen: a page and a block in the address change nothing.
func TestAScreenLinkIgnoresAPageBlock(t *testing.T) {
	ctx, eventID, _ := resultsRequest(t, "/api/events/x/results?page=final&block=b1&token=t")
	ctx.Request = ctx.Request.WithContext(context.WithValue(context.WithValue(ctx.Request.Context(), liveScreenEventKey{}, eventID), liveScreenTokenKey{}, "t"))
	access := resultsAccess(ctx, eventID)
	if !access.Screen || access.Block != nil || access.ScreenToken != "t" {
		t.Fatalf("access = %+v", access)
	}
}

func TestResultsBlockAnswersWithTheLayoutAndNoLinkToken(t *testing.T) {
	layout := eventContentModel.DefaultLiveLayout()
	layout.Brand = &eventContentModel.LiveBrand{Background: "#06262B", Text: "#F3F7F4", Accent: "#FFB52E"}
	screenID := uuid.Must(uuid.NewV7())
	var gotRef eventUseCase.ResultsBlockRef
	h := NewEventSelfAPIHandler(fakeUseCase{block: func(_ context.Context, _ uuid.UUID, ref eventUseCase.ResultsBlockRef, access eventUseCase.ResultsAccess) (eventUseCase.LiveScreenView, error) {
		gotRef = ref
		if access.Screen || access.ScreenToken != "" {
			t.Fatalf("a page reader has no screen access: %+v", access)
		}
		return eventUseCase.LiveScreenView{ScreenID: screenID, ScreenName: "Hall", Layout: layout}, nil
	}}, nil)
	ctx, _, recorder := resultsRequest(t, "/api/events/x/content/pages/final/results/b1?token=secret-link-token")
	ctx.Params = append(ctx.Params, gin.Param{Key: "slug", Value: "final"}, gin.Param{Key: "blockID", Value: "b1"})
	h.resultsBlock(ctx)
	body := recorder.Body.String()
	if gotRef.Slug != "final" || gotRef.BlockID != "b1" {
		t.Fatalf("ref = %+v", gotRef)
	}
	if strings.Contains(body, "secret-link-token") || strings.Contains(strings.ToLower(body), "token") {
		t.Fatalf("the answer must not carry a link token: %s", body)
	}
	if !strings.Contains(body, `"brand"`) || !strings.Contains(body, "#06262B") || !strings.Contains(body, screenID.String()) {
		t.Fatalf("the answer must carry the screen and its brand: %s", body)
	}
}
