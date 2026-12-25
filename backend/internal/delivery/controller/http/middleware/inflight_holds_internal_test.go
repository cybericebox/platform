package middleware

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/config"
)

// One session may wait on a few reads only, and the callers without one share a part of the holds.
func TestHoldsAreCappedPerSession(t *testing.T) {
	gin.SetMode(gin.TestMode)
	l := NewInflightLimiter(config.InflightConfig{}, func(ctx *gin.Context) (string, bool) {
		key := ctx.GetHeader("X-Session")
		return key, key != ""
	})
	caller := func(session string) *gin.Context {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Request = httptest.NewRequest("GET", "/", nil)
		ctx.Request.Header.Set("X-Session", session)
		return ctx
	}
	take := func(session string) (bool, func()) {
		slots, leave := l.holdCap(caller(session))
		select {
		case slots <- struct{}{}:
			return true, func() { <-slots; leave() }
		default:
			leave()
			return false, nil
		}
	}
	var release []func()
	for range inflightHoldsPerSession {
		ok, done := take("one")
		require.True(t, ok)
		release = append(release, done)
	}
	ok, _ := take("one")
	require.False(t, ok, "a session past its holds")
	ok, done := take("two")
	require.True(t, ok, "another session")
	done()
	for _, done := range release {
		done()
	}
	require.Empty(t, l.held)

	anonymous, leave := l.holdCap(caller(""))
	require.Nil(t, leave)
	require.Equal(t, inflightHoldsAnonymous, cap(anonymous))
}
