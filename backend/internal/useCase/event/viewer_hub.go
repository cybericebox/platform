package event

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// The signals of an approved participant: the tasks of the board, the own team, the results of the others. One poller
// per event and process reads them for everybody who listens: two reads for the event and one for their teams, never
// one per client. A stamp is built only from what its reader may see, so a signal tells nothing by its timing: a hidden
// task moves no board, another team's work no team, and under a freeze the others' solves no results.

// ViewerStamps are the opaque stamps of what one participant's pages show.
type ViewerStamps struct {
	// Board: the tasks every participant's board lists and what the board shows of them.
	Board string
	// Team: the own team, its tasks, attempts, hints and labs.
	Team string
	// Results: the solves of the visible teams, as far as this reader is shown them.
	Results string
}

const (
	// viewerPollInterval is how often the stamps of an event are read: the own team's work comes within this.
	viewerPollInterval = 3 * time.Second
	// viewerGather is how long a poller woken by a new listener waits for more of them, to read once for all.
	viewerGather      = 200 * time.Millisecond
	viewerReadTimeout = 5 * time.Second
)

type viewerListener struct {
	teamID uuid.UUID
	stamps chan ViewerStamps
	last   *ViewerStamps
}

type viewerTopic struct {
	listeners map[*viewerListener]struct{}
	kick      chan struct{}
	cancel    context.CancelFunc
}

type viewerHub struct {
	mu     sync.Mutex
	topics map[uuid.UUID]*viewerTopic
	// read answers the stamps of the teams of an event (every team it was asked for).
	read     func(ctx context.Context, eventID uuid.UUID, teams []uuid.UUID) (map[uuid.UUID]ViewerStamps, error)
	interval time.Duration
}

func newViewerHub(read func(context.Context, uuid.UUID, []uuid.UUID) (map[uuid.UUID]ViewerStamps, error)) *viewerHub {
	return &viewerHub{topics: map[uuid.UUID]*viewerTopic{}, read: read, interval: viewerPollInterval}
}

// subscribe joins the signals of one team of an event: the current stamps, then the newer ones on the channel.
func (h *viewerHub) subscribe(ctx context.Context, eventID, teamID uuid.UUID) (ViewerStamps, <-chan ViewerStamps, func(), error) {
	listener := &viewerListener{teamID: teamID, stamps: make(chan ViewerStamps, 1)}
	h.mu.Lock()
	topic := h.topics[eventID]
	if topic == nil {
		pollCtx, cancel := context.WithCancel(context.Background())
		topic = &viewerTopic{listeners: map[*viewerListener]struct{}{}, kick: make(chan struct{}, 1), cancel: cancel}
		h.topics[eventID] = topic
		go h.poll(pollCtx, eventID, topic)
	}
	topic.listeners[listener] = struct{}{}
	h.mu.Unlock()
	leave := sync.OnceFunc(func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(topic.listeners, listener)
		if len(topic.listeners) == 0 {
			topic.cancel()
			if h.topics[eventID] == topic {
				delete(h.topics, eventID)
			}
		}
	})
	select {
	case topic.kick <- struct{}{}:
	default:
	}
	wait := time.NewTimer(viewerReadTimeout)
	defer wait.Stop()
	select {
	case first := <-listener.stamps:
		return first, listener.stamps, leave, nil
	case <-wait.C:
		leave()
		return ViewerStamps{}, nil, nil, fmt.Errorf("the stamps of the event were not read in time")
	case <-ctx.Done():
		leave()
		return ViewerStamps{}, nil, nil, ctx.Err()
	}
}

func (h *viewerHub) poll(ctx context.Context, eventID uuid.UUID, topic *viewerTopic) {
	ticker := time.NewTicker(h.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-topic.kick:
			select {
			case <-ctx.Done():
				return
			case <-time.After(viewerGather):
			}
		}
		h.look(ctx, eventID, topic)
	}
}

func (h *viewerHub) look(ctx context.Context, eventID uuid.UUID, topic *viewerTopic) {
	h.mu.Lock()
	seen := map[uuid.UUID]bool{}
	teams := make([]uuid.UUID, 0, len(topic.listeners))
	for listener := range topic.listeners {
		if !seen[listener.teamID] {
			seen[listener.teamID] = true
			teams = append(teams, listener.teamID)
		}
	}
	h.mu.Unlock()
	if len(teams) == 0 {
		return
	}
	readCtx, cancel := context.WithTimeout(ctx, viewerReadTimeout)
	defer cancel()
	stamps, err := h.read(readCtx, eventID, teams)
	if err != nil {
		if ctx.Err() == nil {
			log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Signal stream: cannot read the stamps of the event")
		}
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for listener := range topic.listeners {
		next, ok := stamps[listener.teamID]
		if !ok || listener.last != nil && *listener.last == next {
			continue
		}
		listener.last = &next
		// A slow client gets the newest.
		select {
		case <-listener.stamps:
		default:
		}
		listener.stamps <- next
	}
}

// ViewerTeam is the team whose signals the user may watch: that of an approved participant of the event.
func (u *EventUseCase) ViewerTeam(ctx context.Context, eventID, userID uuid.UUID) (uuid.UUID, error) {
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		return uuid.Nil, participantModel.ErrParticipantAccessForbidden.Err()
	}
	if p.Status != participantModel.StatusApproved || p.TeamID == nil {
		return uuid.Nil, participantModel.ErrParticipantNotApproved.Err()
	}
	return *p.TeamID, nil
}

// WatchViewer joins the signals of the user's own team in the event (see viewerHub).
func (u *EventUseCase) WatchViewer(ctx context.Context, eventID, userID uuid.UUID) (ViewerStamps, <-chan ViewerStamps, func(), error) {
	teamID, err := u.ViewerTeam(ctx, eventID, userID)
	if err != nil {
		return ViewerStamps{}, nil, nil, err
	}
	u.runHub.viewerOnce.Do(func() { u.runHub.viewer = newViewerHub(u.ViewerStampsOf) })
	return u.runHub.viewer.subscribe(ctx, eventID, teamID)
}

// ViewerStampsOf reads the stamps of the teams: what every participant shares, then what each team has of its own.
func (u *EventUseCase) ViewerStampsOf(ctx context.Context, eventID uuid.UUID, teams []uuid.UUID) (map[uuid.UUID]ViewerStamps, error) {
	policy, err := u.loadResultsPolicy(ctx, eventID, ResultsAccess{})
	if err != nil {
		return nil, err
	}
	// The rules of an approved participant: no staff is told anything here.
	policy.participant = &participantModel.Participant{Status: participantModel.StatusApproved}
	now := time.Now()
	visibility := policy.visibility()
	board, err := u.signals.Board(ctx, eventID, u.dbNow(ctx))
	if err != nil {
		return nil, fmt.Errorf("read the board stamp: %w", err)
	}
	results, shown := "", policy.availability(now) == ResultsAvailable
	if shown || visibility.solves.ShowsCount() {
		if results, err = u.signals.VisibleSolves(ctx, eventID, policy.freeze(now, false).cutoff()); err != nil {
			return nil, fmt.Errorf("read the solves stamp: %w", err)
		}
	}
	own, err := u.signals.Teams(ctx, eventID, teams)
	if err != nil {
		return nil, fmt.Errorf("read the team stamps: %w", err)
	}
	// What the settings show is part of the answers too.
	settings := fmt.Sprintf("%v|%v", visibility, shown)
	common := ViewerStamps{Board: opaque(board, settings), Results: opaque(results, settings)}
	out := make(map[uuid.UUID]ViewerStamps, len(own))
	for team, stamp := range own {
		next := common
		next.Team = stamp
		out[team] = next
	}
	return out, nil
}

// opaque is a short mark of the parts: nothing of them can be read back.
func opaque(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "|")))
	return hex.EncodeToString(sum[:8])
}
