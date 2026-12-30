package event

import (
	"context"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// The stream of the run (the button, the countdown, the parts) is a signal only: "the run of the event changed, read it
// again". One poller per event and process reads one cheap revision; every connected client gets the signal from it.
// A client never polls the database. The poller exists while somebody listens.

// RunSignal says the run of an event changed; ServerNow is the clock of the database when it was read.
type RunSignal struct {
	Revision  string
	ServerNow time.Time
}

// runPollInterval is how often the poller of an event reads the revision.
const runPollInterval = time.Second

type runHub struct {
	mu     sync.Mutex
	topics map[uuid.UUID]*runTopic
	// read is the one cheap read of the revision of an event; replaced by a test.
	read func(ctx context.Context, eventID uuid.UUID) (RunSignal, error)
	// interval is the poll period of one poller.
	interval time.Duration
}

// runHubHolder is the lazily made hub of the use case; a pointer, so the copies of the use case in a transaction share it.
type runHubHolder struct {
	once sync.Once
	// staff reads the revision of everything the organizers' screens show; participants the revision of what a participant
	// can see (an autosave of the settings of the event wakes nobody of them).
	staff, participants *runHub
	// panel are the parts of the frame of the organizers' panel (see panel_hub.go).
	panelOnce sync.Once
	panel     map[PanelPart]*runHub
	// viewer are the signals of the participants (see viewer_hub.go).
	viewerOnce sync.Once
	viewer     *viewerHub
	// journal are the signals of the organisers' journals and lists (see staff_hub.go).
	journalOnce sync.Once
	journal     *runHub
	// join are the signals of those whose application waits (see join_hub.go).
	joinOnce sync.Once
	join     *viewerHub
}

type runTopic struct {
	subs map[chan RunSignal]struct{}
	last RunSignal
	// ready closes when the first read of the topic is done (err tells how it went); cancel stops the poller.
	ready  chan struct{}
	err    error
	cancel context.CancelFunc
}

func newRunHub(read func(ctx context.Context, eventID uuid.UUID) (RunSignal, error)) *runHub {
	return &runHub{topics: map[uuid.UUID]*runTopic{}, read: read, interval: runPollInterval}
}

// runReadTimeout bounds one read of the revision: a slow database stops one event's stream, never the others.
const runReadTimeout = 5 * time.Second

// Subscribe joins the stream of an event: the current signal, a channel of the next ones (a slow client gets the newest and
// misses none that matters, a signal only says "read again"), and the leave function. The shared lock is held only for
// the bookkeeping: the first read of an event is made outside it, by the one subscriber that made the topic; the others
// wait for that read (or their own cancellation).
func (h *runHub) Subscribe(ctx context.Context, eventID uuid.UUID) (RunSignal, <-chan RunSignal, func(), error) {
	for {
		h.mu.Lock()
		topic := h.topics[eventID]
		creator := false
		if topic == nil {
			topic = &runTopic{subs: map[chan RunSignal]struct{}{}, ready: make(chan struct{})}
			h.topics[eventID] = topic
			creator = true
		}
		h.mu.Unlock()
		if creator {
			readCtx, cancelRead := context.WithTimeout(ctx, runReadTimeout)
			first, err := h.read(readCtx, eventID)
			cancelRead()
			h.mu.Lock()
			if err != nil {
				topic.err = err
				delete(h.topics, eventID)
				close(topic.ready)
				h.mu.Unlock()
				return RunSignal{}, nil, nil, err
			}
			pollCtx, cancel := context.WithCancel(context.Background())
			topic.last, topic.cancel = first, cancel
			close(topic.ready)
			h.mu.Unlock()
			go h.poll(pollCtx, eventID, topic)
		} else {
			select {
			case <-topic.ready:
			case <-ctx.Done():
				return RunSignal{}, nil, nil, ctx.Err()
			}
			if topic.err != nil {
				continue // the creator failed and removed the topic: try as a new one
			}
		}
		h.mu.Lock()
		if h.topics[eventID] != topic {
			h.mu.Unlock()
			continue // the last subscriber left meanwhile
		}
		ch := make(chan RunSignal, 1)
		topic.subs[ch] = struct{}{}
		current := topic.last
		h.mu.Unlock()
		leave := func() {
			h.mu.Lock()
			defer h.mu.Unlock()
			if _, ok := topic.subs[ch]; !ok {
				return
			}
			delete(topic.subs, ch)
			if len(topic.subs) == 0 {
				topic.cancel()
				if h.topics[eventID] == topic {
					delete(h.topics, eventID)
				}
			}
		}
		return current, ch, leave, nil
	}
}

func (h *runHub) poll(ctx context.Context, eventID uuid.UUID, topic *runTopic) {
	ticker := time.NewTicker(h.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		readCtx, cancelRead := context.WithTimeout(ctx, runReadTimeout)
		next, err := h.read(readCtx, eventID)
		cancelRead()
		if err != nil {
			if ctx.Err() == nil {
				log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Run stream: cannot read the revision")
			}
			continue
		}
		h.mu.Lock()
		changed := next.Revision != topic.last.Revision
		topic.last = next
		if changed {
			for ch := range topic.subs {
				select {
				case ch <- next:
				default:
					// the client has an unread signal: replace it with the newest
					select {
					case <-ch:
					default:
					}
					select {
					case ch <- next:
					default:
					}
				}
			}
		}
		h.mu.Unlock()
	}
}

// requireRunViewer lets in staff who may read the event and approved participants; nobody else watches the run. The answer says
// whether the viewer is a participant (and so gets the signal of what a participant sees).
func (u *EventUseCase) requireRunViewer(ctx context.Context, eventID, userID uuid.UUID) (participant bool, err error) {
	if p, getErr := u.participants.Get(ctx, eventID, userID); getErr == nil && p.Status == participantModel.StatusApproved {
		return true, nil
	}
	return false, u.RequireReadEvent(ctx, eventID, userID)
}

// RunViewer says whether the user may watch the run of the event, and whether as a participant. A stream that carries
// the run asks it again while it is open, so a right taken away ends it.
func (u *EventUseCase) RunViewer(ctx context.Context, eventID, userID uuid.UUID) (participant bool, err error) {
	return u.requireRunViewer(ctx, eventID, userID)
}

// WatchRun joins the stream of the run of an event (see runHub): the current signal, the channel of the next ones and the
// function that leaves. Many clients of one event share one poller of this process.
func (u *EventUseCase) WatchRun(ctx context.Context, eventID, userID uuid.UUID) (RunSignal, <-chan RunSignal, func(), error) {
	participant, err := u.requireRunViewer(ctx, eventID, userID)
	if err != nil {
		return RunSignal{}, nil, nil, err
	}
	u.runHub.once.Do(func() {
		u.runHub.staff = newRunHub(func(ctx context.Context, id uuid.UUID) (RunSignal, error) {
			revision, now, readErr := u.events.RunRevision(ctx, id)
			return RunSignal{Revision: revision, ServerNow: now}, readErr
		})
		u.runHub.participants = newRunHub(func(ctx context.Context, id uuid.UUID) (RunSignal, error) {
			revision, now, readErr := u.events.RunRevisionForParticipants(ctx, id)
			return RunSignal{Revision: revision, ServerNow: now}, readErr
		})
	})
	if participant {
		return u.runHub.participants.Subscribe(ctx, eventID)
	}
	return u.runHub.staff.Subscribe(ctx, eventID)
}
