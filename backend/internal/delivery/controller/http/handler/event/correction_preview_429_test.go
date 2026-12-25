package event

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	errPkg "github.com/cybericebox/platform/backend/pkg/err"
)

// A preview that waits for another one, or runs out of time, answers 429 with the wait in Retry-After.
func TestCorrectionPreviewRefusalsAre429WithRetryAfter(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for name, c := range map[string]struct {
		err   errPkg.Error
		after string
	}{
		"busy":     {eventChallengeModel.ErrCorrectionPreviewBusy.WithDetail(errPkg.DetailRetryAfterSeconds, int64(2)).Err(), "2"},
		"too slow": {eventChallengeModel.ErrCorrectionPreviewTooSlow.WithDetail(errPkg.DetailRetryAfterSeconds, int64(10)).Err(), "10"},
	} {
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest(http.MethodPost, "/", nil)
		response.AbortWithStatus(ctx, c.err)
		if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != c.after {
			t.Errorf("%s: status=%d Retry-After=%q body=%s", name, rec.Code, rec.Header().Get("Retry-After"), rec.Body.String())
		}
	}
}
