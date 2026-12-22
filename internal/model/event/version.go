package eventModel

import (
	"context"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

// The version of a setting is the moment it was last written (its updated_at), cut to microseconds as the database keeps
// it. A client that read a setting sends the version it read in If-Match when it writes the setting back; when someone
// else wrote it in between, the write is refused with ErrEventModified (409) and the client reloads. Without If-Match
// the write is not checked (the earlier behaviour).

type expectedVersionKey struct{}

// expectation is the version one request sent. It is checked once, against the first setting the request writes: a request
// edits one setting, and what it writes after that (a rollback, a second row of the same save) is its own doing.
type expectation struct {
	at    time.Time
	spent atomic.Bool
}

// Version renders the version of a setting last written at t, the value of the ETag and If-Match headers.
func Version(t time.Time) string {
	return `"` + strconv.FormatInt(t.UTC().UnixMicro(), 10) + `"`
}

// ParseVersion reads an If-Match value: one quoted version, or a bare number. Weak validators (W/"...") are accepted.
func ParseVersion(header string) (time.Time, bool) {
	v := strings.TrimSpace(header)
	v = strings.TrimPrefix(v, "W/")
	v = strings.Trim(v, `"`)
	micro, err := strconv.ParseInt(v, 10, 64)
	if err != nil || micro <= 0 {
		return time.Time{}, false
	}
	return time.UnixMicro(micro).UTC(), true
}

// WithExpectedVersion carries the version a client says it read into the use case, for one request.
func WithExpectedVersion(ctx context.Context, version time.Time) context.Context {
	return context.WithValue(ctx, expectedVersionKey{}, &expectation{at: version})
}

// ExpectedVersion is the version the client sent, if it sent one.
func ExpectedVersion(ctx context.Context) (time.Time, bool) {
	e, ok := ctx.Value(expectedVersionKey{}).(*expectation)
	if !ok {
		return time.Time{}, false
	}
	return e.at, true
}

// CheckExpectedVersion is ErrEventModified when the client sent a version and the setting has another one now. Only the
// first call of a request checks.
func CheckExpectedVersion(ctx context.Context, current time.Time) error {
	e, ok := ctx.Value(expectedVersionKey{}).(*expectation)
	if !ok || !e.spent.CompareAndSwap(false, true) {
		return nil
	}
	if !e.at.Equal(current.UTC().Truncate(time.Microsecond)) {
		return ErrEventModified.Err()
	}
	return nil
}
