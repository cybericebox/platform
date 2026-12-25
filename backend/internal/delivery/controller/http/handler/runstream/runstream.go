// Package runstream serves the stream of the run of an event (the button, the countdown, the parts) to managers and to
// participants. The stream is a signal only; the client reads the run again when it comes.
package runstream

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/sse"
	"github.com/cybericebox/platform/backend/internal/limits"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Watcher is the part of the event use case the stream needs: one shared poller per event behind it.
type Watcher interface {
	WatchRun(ctx context.Context, eventID, userID uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error)
}

type payload struct {
	Revision  string    `json:"Revision"`
	ServerNow time.Time `json:"ServerNow"`
}

// Serve streams "run-changed" events: one at once with the current revision and the clock of the database, then one each
// time the run changes. The budget is per account, as for the other streams.
func Serve(ctx *gin.Context, w Watcher, eventID, userID uuid.UUID) {
	key, limit := "anonymous:"+eventID.String(), limits.Get().StreamsAnonymousPerEvent
	if claims, found := rbac.CurrentUserSessionFromContext(ctx.Request.Context()); found {
		key, limit = "user:"+claims.UserID.String(), limits.Get().StreamsPerUser
	}
	release, admitted := sse.Streams.Acquire("run:"+key, limit)
	if !admitted {
		response.AbortWithTooManyRequests(ctx, response.StreamRetryAfter)
		return
	}
	defer release()
	flusher, streamCtx, cancel, err := sse.Open(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer cancel()
	current, signals, leave, err := w.WatchRun(streamCtx, eventID, userID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer leave()
	sse.WriteHeaders(ctx)
	write := func(s eventUseCase.RunSignal) bool {
		body, marshalErr := json.Marshal(payload{Revision: s.Revision, ServerNow: s.ServerNow})
		if marshalErr != nil {
			return false
		}
		_, _ = fmt.Fprintf(ctx.Writer, "event: run-changed\ndata: %s\n\n", body)
		flusher.Flush()
		return true
	}
	if !write(current) {
		return
	}
	heartbeat := time.NewTicker(sse.HeartbeatInterval)
	defer heartbeat.Stop()
	for {
		select {
		case <-streamCtx.Done():
			return
		case s := <-signals:
			if !write(s) {
				return
			}
		case <-heartbeat.C:
			sse.Heartbeat(ctx.Writer, flusher)
		}
	}
}
