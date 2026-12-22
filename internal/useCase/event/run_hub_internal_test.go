package event

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

// Many clients of one event share one poller: the database is read once per tick, however many listen, and a change
// reaches all of them; with nobody left the poller stops.
func TestRunHubOnePollerPerEvent(t *testing.T) {
	var reads atomic.Int64
	var revision atomic.Int64
	hub := newRunHub(func(context.Context, uuid.UUID) (RunSignal, error) {
		reads.Add(1)
		return RunSignal{Revision: string(rune('a' + revision.Load())), ServerNow: time.Now()}, nil
	})
	hub.interval = 10 * time.Millisecond
	eventID := uuid.Must(uuid.NewV7())
	const clients = 50
	var leaves []func()
	var chans []<-chan RunSignal
	for range clients {
		_, ch, leave, err := hub.Subscribe(context.Background(), eventID)
		if err != nil {
			t.Fatal(err)
		}
		chans = append(chans, ch)
		leaves = append(leaves, leave)
	}
	time.Sleep(120 * time.Millisecond)
	if n := reads.Load(); n > 40 {
		t.Fatalf("%d clients must not multiply the reads: %d reads in 120 ms at a 10 ms tick", clients, n)
	}
	revision.Store(1)
	var wg sync.WaitGroup
	for _, ch := range chans {
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case s := <-ch:
				if s.Revision != "b" {
					t.Errorf("signal %q", s.Revision)
				}
			case <-time.After(2 * time.Second):
				t.Error("a client did not get the change")
			}
		}()
	}
	wg.Wait()
	for _, leave := range leaves {
		leave()
	}
	time.Sleep(50 * time.Millisecond)
	before := reads.Load()
	time.Sleep(100 * time.Millisecond)
	if reads.Load() != before {
		t.Fatal("the poller must stop when the last client leaves")
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if len(hub.topics) != 0 {
		t.Fatal("the topic must be gone")
	}
}

// A read of one event that hangs stops that event only: another event subscribes and gets its signals meanwhile.
func TestRunHubSlowReadOfOneEventDoesNotBlockOthers(t *testing.T) {
	slow, fast := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	release := make(chan struct{})
	hub := newRunHub(func(ctx context.Context, id uuid.UUID) (RunSignal, error) {
		if id == slow {
			select {
			case <-release:
			case <-ctx.Done():
				return RunSignal{}, ctx.Err()
			}
		}
		return RunSignal{Revision: "x", ServerNow: time.Now()}, nil
	})
	hub.interval = 10 * time.Millisecond
	started := make(chan struct{})
	go func() {
		close(started)
		_, _, leave, err := hub.Subscribe(context.Background(), slow)
		if err == nil {
			leave()
		}
	}()
	<-started
	time.Sleep(50 * time.Millisecond)
	done := make(chan error, 1)
	go func() {
		_, _, leave, err := hub.Subscribe(context.Background(), fast)
		if err == nil {
			leave()
		}
		done <- err
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("a hanging read of one event blocked the subscription of another")
	}
	close(release)
}
