package sse

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

// A quiet stream reaches the browser at once: the answer has a first byte (a tunnel or an edge holds the headers
// of an empty body) and nginx is told not to buffer it.
func TestWriteHeadersReachTheReaderAtOnce(t *testing.T) {
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	WriteHeaders(ctx)
	if got := recorder.Header().Get("X-Accel-Buffering"); got != "no" {
		t.Fatalf("X-Accel-Buffering = %q", got)
	}
	if !recorder.Flushed || recorder.Body.String() != ": open\n\n" {
		t.Fatalf("flushed = %v, body = %q", recorder.Flushed, recorder.Body.String())
	}
}
