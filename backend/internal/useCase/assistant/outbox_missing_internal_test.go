package assistant

import (
	"errors"
	"fmt"
	"testing"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// A brain without an outbox answers the stream with Unimplemented, which watchOnce wraps: it is no failure to warn of every minute.
func TestABrainWithoutAnOutboxIsNoFailure(t *testing.T) {
	if !noOutbox(fmt.Errorf("read the outbox hello: %w", status.Error(codes.Unimplemented, "unknown service"))) {
		t.Fatal("Unimplemented means that there is no outbox")
	}
	for _, err := range []error{nil, errors.New("ended"), status.Error(codes.Unavailable, "down")} {
		if noOutbox(err) {
			t.Fatalf("%v is not a missing outbox", err)
		}
	}
}
