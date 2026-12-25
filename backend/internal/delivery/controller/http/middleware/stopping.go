package middleware

import "context"

type stoppingKey struct{}

// WithStopping carries the signal of a server that is shutting down: a request that only waits ends its wait at once.
func WithStopping(ctx context.Context, stopping <-chan struct{}) context.Context {
	return context.WithValue(ctx, stoppingKey{}, stopping)
}

// Stopping is closed when the server is shutting down; nil, which never happens, without that signal.
func Stopping(ctx context.Context) <-chan struct{} {
	stopping, _ := ctx.Value(stoppingKey{}).(<-chan struct{})
	return stopping
}
