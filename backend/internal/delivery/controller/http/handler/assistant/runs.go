package assistant

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/sse"
	"github.com/cybericebox/platform/backend/internal/limits"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const (
	// eventsPage is how many stored events one read of the stream takes.
	eventsPage = 200
	// eventsPoll is how often the stream looks at the storage for new events.
	eventsPoll = 700 * time.Millisecond
)

type (
	runResponse struct {
		ID string `json:"ID"`
		// State is starting, running, closing, finished, failed or stopped.
		State         string `json:"State"`
		FailureReason string `json:"FailureReason,omitempty"`
		VersionID     string `json:"VersionID"`
		VariantID     string `json:"VariantID"`
		// Opponent is the 1-based position of the opponent in the variant's manifest (an opponent run only), Role its role.
		Opponent int    `json:"Opponent,omitempty"`
		Role     string `json:"Role,omitempty"`
		// DeployID is the test lab of the run (it shows with the author's other test labs).
		DeployID string `json:"DeployID"`
		LastSeq  int64  `json:"LastSeq"`
		// Measurement is the brain's final aggregate, as it sent it.
		Measurement json.RawMessage `json:"Measurement,omitempty"`
		CreatedAt   time.Time       `json:"CreatedAt"`
		StartedAt   *time.Time      `json:"StartedAt,omitempty"`
		FinishedAt  *time.Time      `json:"FinishedAt,omitempty"`
		ExpiresAt   time.Time       `json:"ExpiresAt"`
	}

	answerResponse struct {
		Seq        int64     `json:"Seq"`
		SubtaskRef string    `json:"SubtaskRef"`
		Correct    bool      `json:"Correct"`
		At         time.Time `json:"At"`
	}

	runDetailResponse struct {
		runResponse
		Answers []answerResponse `json:"Answers"`
	}
)

func timePtr(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

func runToResponse(run assistantModel.Run) runResponse {
	out := runResponse{
		ID: run.ID.String(), State: string(run.State), FailureReason: run.FailureReason, VersionID: run.VersionID.String(),
		VariantID: run.VariantID.String(), DeployID: run.DeployID.String(), LastSeq: run.LastSeq, Measurement: run.Measurement,
		CreatedAt: run.CreatedAt, StartedAt: timePtr(run.StartedAt), FinishedAt: timePtr(run.FinishedAt), ExpiresAt: run.ExpiresAt,
	}
	if run.Opponent > 0 {
		out.Opponent, out.Role = run.Opponent, run.Role
	}
	return out
}

func runID(c *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.FromString(c.Param("runID"))
	if err != nil {
		response.AbortWithBadRequest(c)
		return uuid.Nil, false
	}
	return id, true
}

// lastEventID reads the position to resume from: ?after=, else the Last-Event-ID header an EventSource sends when it
// reconnects.
func lastEventID(c *gin.Context) (int64, bool) {
	raw := c.Query("after")
	if raw == "" {
		raw = c.GetHeader("Last-Event-ID")
	}
	if raw == "" {
		return 0, true
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 0 {
		return 0, false
	}
	return n, true
}

// writeEvent writes one stored frame as the brain sent it: the id is its sequence number, the data its text.
func writeEvent(c *gin.Context, e assistantModel.RunEvent) {
	var b strings.Builder
	_, _ = fmt.Fprintf(&b, "id: %d\n", e.Seq)
	if e.Type != "" {
		_, _ = fmt.Fprintf(&b, "event: %s\n", strings.NewReplacer("\r", "", "\n", "").Replace(e.Type))
	}
	for _, line := range strings.Split(e.Data, "\n") {
		_, _ = fmt.Fprintf(&b, "data: %s\n", strings.TrimSuffix(line, "\r"))
	}
	b.WriteString("\n")
	_, _ = c.Writer.WriteString(b.String())
}

// serveEvents serves the stored events of a run to the page: from `after`, until the run is over, with a heartbeat. The actor is
// asked again from time to time (revalidate), since access may be taken away while the stream is open.
func serveEvents(c *gin.Context, actor exerciseUseCase.Actor, after int64, read func(ctx context.Context, after int64, limit int) ([]assistantModel.RunEvent, assistantModel.RunState, error), revalidateAccess func(ctx context.Context) error) {
	release, admitted := sse.Streams.Acquire("measure:"+actor.UserID.String(), limits.Get().StreamsPerUser)
	if !admitted {
		response.AbortWithTooManyRequests(c, response.StreamRetryAfter)
		return
	}
	defer release()
	flusher, streamCtx, cancel, err := sse.Open(c)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	defer cancel()
	c.Header("X-Content-Type-Options", "nosniff")
	sse.WriteHeaders(c)
	poll := time.NewTicker(eventsPoll)
	defer poll.Stop()
	heartbeat := time.NewTicker(sse.HeartbeatInterval)
	defer heartbeat.Stop()
	revalidate := time.NewTicker(sse.RevalidateInterval)
	defer revalidate.Stop()
	for {
		// A run that is over is read in full and then the stream ends: the state is read before the events, so none is missed.
		events, state, readErr := read(streamCtx, after, eventsPage)
		if readErr != nil {
			return
		}
		for _, e := range events {
			writeEvent(c, e)
			after = e.Seq
		}
		if len(events) > 0 {
			flusher.Flush()
			continue
		}
		if !state.Active() {
			return
		}
		select {
		case <-streamCtx.Done():
			return
		case <-heartbeat.C:
			sse.Heartbeat(c.Writer, flusher)
		case <-revalidate.C:
			// The reader may lose access while the stream is open (a role taken away).
			if authErr := revalidateAccess(streamCtx); authErr != nil {
				return
			}
		case <-poll.C:
		}
	}
}
