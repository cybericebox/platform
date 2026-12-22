package authz

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

type countingStore struct {
	grants []Grant
	reads  int
}

func (c *countingStore) PlatformGrants(context.Context, Subject) ([]Grant, error) {
	c.reads++
	return c.grants, nil
}
func (c *countingStore) EventGrants(context.Context, Subject, uuid.UUID) ([]Grant, error) {
	c.reads++
	return c.grants, nil
}
func (c *countingStore) AllEventGrants(context.Context, Subject) (map[uuid.UUID][]Grant, error) {
	c.reads++
	return nil, nil
}

// A long request (a live stream re-checking its reader) keeps the access_version of its start. Without an age bound its
// cache entry would never end, and a person removed from the event would keep the stream until it ends by itself.
func TestCachedStore_AnEntryEndsByAgeEvenWhenTheVersionHasNotMoved(t *testing.T) {
	now := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	clock := func() time.Time { return now }
	store := &countingStore{grants: []Grant{{Role: EventJury}}}
	cache := NewCachedStore(store, 10).WithMaxAge(30*time.Second, clock)
	s := Subject{UserID: uuid.Must(uuid.NewV4()), SignedIn: true, Version: 7}
	event := uuid.Must(uuid.NewV4())

	if _, err := cache.EventGrants(context.Background(), s, event); err != nil {
		t.Fatal(err)
	}
	now = now.Add(29 * time.Second)
	_, _ = cache.EventGrants(context.Background(), s, event)
	if store.reads != 1 {
		t.Fatalf("the entry of 29 seconds was read again: %d reads", store.reads)
	}
	// The grant is removed: the stream still carries version 7, but the entry is older than the bound.
	store.grants = nil
	now = now.Add(2 * time.Second)
	got, _ := cache.EventGrants(context.Background(), s, event)
	if store.reads != 2 || len(got) != 0 {
		t.Fatalf("the entry past its age was used: %d reads, grants %v", store.reads, got)
	}
}

// A new version is a miss at once, whatever the age.
func TestCachedStore_ANewVersionIsAMiss(t *testing.T) {
	store := &countingStore{}
	cache := NewCachedStore(store, 10)
	s := Subject{UserID: uuid.Must(uuid.NewV4()), SignedIn: true, Version: 1}
	_, _ = cache.PlatformGrants(context.Background(), s)
	s.Version = 2
	_, _ = cache.PlatformGrants(context.Background(), s)
	if store.reads != 2 {
		t.Fatalf("reads = %d, want 2", store.reads)
	}
}
