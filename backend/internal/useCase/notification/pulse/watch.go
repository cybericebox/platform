package pulseUseCase

import (
	"context"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"
)

// watchInterval is how often the inboxes of everybody who holds a stream are looked at, in one read.
const watchInterval = 5 * time.Second

const watchReadTimeout = 5 * time.Second

// inboxWatch is one poller per process for all open signal streams: it reads the stamps of the watched users and wakes
// the streams of those whose stamp moved. It runs only while somebody listens.
type inboxWatch struct {
	read     func(ctx context.Context, userIDs []uuid.UUID) (map[uuid.UUID]string, error)
	interval time.Duration

	mu     sync.Mutex
	subs   map[uuid.UUID]map[chan struct{}]struct{}
	stamps map[uuid.UUID]string
	cancel context.CancelFunc
}

func newInboxWatch(read func(ctx context.Context, userIDs []uuid.UUID) (map[uuid.UUID]string, error)) *inboxWatch {
	return &inboxWatch{read: read, interval: watchInterval, subs: map[uuid.UUID]map[chan struct{}]struct{}{}, stamps: map[uuid.UUID]string{}}
}

// WatchInbox tells when the inbox of the user may have changed; the caller reads the pulse again to see whether it did
// for its site. The second value leaves.
func (p *PulseUseCase) WatchInbox(userID uuid.UUID) (<-chan struct{}, func()) {
	return p.watch.subscribe(userID)
}

func (w *inboxWatch) subscribe(userID uuid.UUID) (<-chan struct{}, func()) {
	woken := make(chan struct{}, 1)
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.subs[userID] == nil {
		w.subs[userID] = map[chan struct{}]struct{}{}
	}
	w.subs[userID][woken] = struct{}{}
	if w.cancel == nil {
		ctx, cancel := context.WithCancel(context.Background())
		w.cancel = cancel
		go w.poll(ctx)
	}
	var once sync.Once
	return woken, func() {
		once.Do(func() {
			w.mu.Lock()
			defer w.mu.Unlock()
			delete(w.subs[userID], woken)
			if len(w.subs[userID]) == 0 {
				delete(w.subs, userID)
				delete(w.stamps, userID)
			}
			if len(w.subs) == 0 && w.cancel != nil {
				w.cancel()
				w.cancel = nil
			}
		})
	}
}

func (w *inboxWatch) poll(ctx context.Context) {
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()
	for {
		w.look(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// look reads the stamps once and wakes the streams of the users whose stamp moved. The first stamp of a user is only
// kept: the stream has just read the pulse itself.
func (w *inboxWatch) look(ctx context.Context) {
	w.mu.Lock()
	users := make([]uuid.UUID, 0, len(w.subs))
	for id := range w.subs {
		users = append(users, id)
	}
	w.mu.Unlock()
	if len(users) == 0 {
		return
	}
	readCtx, cancel := context.WithTimeout(ctx, watchReadTimeout)
	defer cancel()
	next, err := w.read(readCtx, users)
	if err != nil {
		if ctx.Err() == nil {
			log.Warn().Err(err).Msg("Signal stream: cannot read the inboxes")
		}
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	for id, stamp := range next {
		listeners, watched := w.subs[id]
		if !watched {
			continue
		}
		before, known := w.stamps[id]
		w.stamps[id] = stamp
		if !known || before == stamp {
			continue
		}
		for woken := range listeners {
			select {
			case woken <- struct{}{}:
			default:
			}
		}
	}
}
