package pulseUseCase

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

func TestInboxWatchWakesOnlyTheUserWhoseStampMoved(t *testing.T) {
	first, second := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	stamps := map[uuid.UUID]string{first: "a", second: "a"}
	reads := 0
	w := newInboxWatch(func(_ context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error) {
		reads++
		out := map[uuid.UUID]string{}
		for _, id := range ids {
			out[id] = stamps[id]
		}
		return out, nil
	})
	w.interval = time.Hour // the test looks by itself
	one, leaveOne := w.subscribe(first)
	two, leaveTwo := w.subscribe(second)
	require.Eventually(t, func() bool { w.mu.Lock(); defer w.mu.Unlock(); return len(w.stamps) > 0 }, time.Second, time.Millisecond)
	w.look(context.Background())
	require.Empty(t, one, "the first stamp is only kept")
	require.Empty(t, two)

	stamps[first] = "b"
	w.look(context.Background())
	require.Len(t, one, 1)
	require.Empty(t, two)

	leaveOne()
	leaveTwo()
	leaveTwo()
	require.Nil(t, w.cancel, "nobody listens: the poller stops")
	require.Empty(t, w.stamps)
}
