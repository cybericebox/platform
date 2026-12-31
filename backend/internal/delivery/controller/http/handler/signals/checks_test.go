package signals

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

type checking struct {
	*fake
	revision string
}

func (c *checking) CheckRevision(context.Context, uuid.UUID) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.revision == "" {
		return "", errors.New("off")
	}
	return c.revision, nil
}

func TestChecksAreWatchedWhereTheyAreKnown(t *testing.T) {
	f := &checking{fake: newFake(), revision: "c1"}
	h := New(f, prot{f.fake}, nil)
	h.checksEvery = 5 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s, joined := h.checksSource(ctx, uuid.Must(uuid.NewV7()))
	require.True(t, joined)
	require.Equal(t, map[string]string{NameChecks: "c1"}, s.revs)
	told := make(chan string, 4)
	go s.run(ctx, func(name, rev string) { told <- name + " " + rev })
	f.set(func() { f.revision = "c2" })
	select {
	case got := <-told:
		require.Equal(t, "checks c2", got)
	case <-time.After(5 * time.Second):
		t.Fatal("nothing was told")
	}
	f.set(func() { f.revision = "" })
	_, joined = h.checksSource(ctx, uuid.Must(uuid.NewV7()))
	require.False(t, joined, "a site without checks keeps asking by itself")
	_, joined = New(f.fake, prot{f.fake}, nil).checksSource(ctx, uuid.Must(uuid.NewV7()))
	require.False(t, joined)
}
