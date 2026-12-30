package ratelimit

import (
	"sync"
	"testing"
	"time"
)

// Attempts made together cannot pass the limit: each is counted before it is checked.
func TestLockoutTakeHoldsAParallelBurst(t *testing.T) {
	l := NewLockout(5, time.Hour, time.Minute, time.Hour)
	var passed int
	var mu sync.Mutex
	var group sync.WaitGroup
	for range 50 {
		group.Go(func() {
			if wait, _ := l.Take("k"); wait == 0 {
				mu.Lock()
				passed++
				mu.Unlock()
			}
		})
	}
	group.Wait()
	if passed != 5 {
		t.Fatalf("passed %d, want 5", passed)
	}
}

// An attempt that was no guess is given back.
func TestLockoutRefundGivesTheAttemptBack(t *testing.T) {
	l := NewLockout(2, time.Hour, time.Minute, time.Hour)
	for range 10 {
		wait, refund := l.Take("k")
		if wait != 0 {
			t.Fatalf("locked after refunds: %v", wait)
		}
		refund()
	}
}
