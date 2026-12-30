package eventAnalytics

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type fileUseCase struct {
	IUseCase
	running   bool
	kind      string
	protected bool
}

func (f *fileUseCase) RequireEventAnalyticsFiles(context.Context, uuid.UUID) error {
	if f.running {
		return eventAnalyticsModel.ErrEventAnalyticsReportNotReady.Err()
	}
	return nil
}

func (f *fileUseCase) EventAnalyticsFileRights(context.Context, uuid.UUID, rbac.Claims) (eventAnalyticsUseCase.FileRights, error) {
	return eventAnalyticsUseCase.FileRights{}, nil
}

func (f *fileUseCase) GetEventAnalyticsStory(context.Context, uuid.UUID) (eventAnalyticsUseCase.StoryView, error) {
	return eventAnalyticsUseCase.StoryView{EventName: "Захід"}, nil
}

func (f *fileUseCase) GetEventAnalyticsBrand(context.Context, uuid.UUID) eventAnalyticsUseCase.EventBrandView {
	return eventAnalyticsUseCase.EventBrandView{}
}

func (f *fileUseCase) GetEventAnalyticsArchive(context.Context, uuid.UUID, eventAnalyticsUseCase.FileRights) (eventAnalyticsUseCase.EventArchiveView, error) {
	return eventAnalyticsUseCase.EventArchiveView{}, nil
}

func (f *fileUseCase) JournalEventAnalyticsFile(_ context.Context, _, _ uuid.UUID, kind string, protected bool) error {
	f.kind, f.protected = kind, protected
	return nil
}

func postFile(t *testing.T, uc *fileUseCase, body string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}))
	}, response.WithErrorHandler)
	NewEventAnalyticsAPIHandler(uc, allowAll{}).Init(router.Group("api"))
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodPost, analyticsURL("report/files"), strings.NewReader(body)))
	return w
}

func TestReportFiles(t *testing.T) {
	for kind, contentType := range map[string]string{"report": "application/pdf", "results": "application/pdf", "archive": "application/zip"} {
		for _, password := range []string{"", "пароль"} {
			uc := &fileUseCase{}
			w := postFile(t, uc, `{"Kind":"`+kind+`","Password":"`+password+`"}`)
			require.Equal(t, http.StatusOK, w.Code, w.Body.String())
			require.Equal(t, contentType, w.Header().Get("Content-Type"))
			require.Equal(t, "private, no-store", w.Header().Get("Cache-Control"))
			require.NotZero(t, w.Body.Len())
			require.Equal(t, kind, uc.kind)
			require.Equal(t, password != "", uc.protected)
		}
	}
}

func TestReportFilesRefusals(t *testing.T) {
	uc := &fileUseCase{running: true}
	require.Equal(t, http.StatusConflict, postFile(t, uc, `{"Kind":"report"}`).Code)
	require.Empty(t, uc.kind)
	for _, body := range []string{`{"Kind":"other"}`, `{}`, `{"Kind":"report","Password":12345}`, `{"Kind":"report","Password":"` + strings.Repeat("a", 128) + `"}`,
		`{"Kind":"report","Password":"   "}`, `{"Kind":"archive","Password":" "}`} {
		refused := &fileUseCase{}
		w := postFile(t, refused, body)
		require.Equal(t, http.StatusBadRequest, w.Code, body)
		require.NotContains(t, w.Body.String(), "12345")
		require.Empty(t, refused.kind, "a refused file is not journalled")
	}
}
