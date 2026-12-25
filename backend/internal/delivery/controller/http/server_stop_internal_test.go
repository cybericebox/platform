package http

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

// A request that only waits learns from its context that the server stops, so Stop does not sit out the wait.
func TestStopReleasesTheRequestsThatWait(t *testing.T) {
	server := NewServer(&config.HTTPServerConfig{Port: "0"}, "", http.NotFoundHandler(), config.HostsConfig{})
	ctx := server.listeners[0].srv.BaseContext(nil)
	select {
	case <-middleware.Stopping(ctx):
		t.Fatal("stopping before Stop")
	default:
	}

	server.Stop(context.Background())
	server.Stop(context.Background())

	_, open := <-middleware.Stopping(ctx)
	require.False(t, open)
}
