// Package signals serves the one stream of small signals of a site: "read this again". A signal carries a name and an
// opaque revision, never data; the page reads what changed by its ordinary request, under the rights of that request.
package signals

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/sse"
	"github.com/cybericebox/platform/backend/internal/limits"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	siteModel "github.com/cybericebox/platform/backend/internal/model/site"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	pulseUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/pulse"
)

// The names of the signals.
const (
	// NameRun: the run of the event changed (the button, the countdown, the parts, the schedule, a big task opened).
	NameRun = "run"
	// NamePulse: GET /notifications/pulse of this site would answer otherwise (banners, inbox).
	NamePulse = "pulse"
	// NameMe: the user's own place in the event (an application decided, a team).
	NameMe = "me"
	// The names of an approved participant.
	// NameBoard: the tasks of the board, or what the board shows of them, changed.
	NameBoard = "board"
	// NameTeam: the own team changed (its people, tasks, solves, attempts, hints, labs).
	NameTeam = "team"
	// NameResults: solves of the visible teams the reader is shown (counts, the own place) changed.
	NameResults = "results"
	// NameChecks: a check of a module by solving it that the reader started has moved on (the catalogue).
	NameChecks = "checks"
)

// pacing is how a change of a name is read by the pages: each waits a random moment within spread, and reads it again no
// sooner than gap after the last time.
type pacing struct{ spread, gap time.Duration }

// The run has no pacing of its own: the page spreads it by its schedule. The points and counts another team moves may
// wait half a minute; the own team's work comes at once.
var pacings = map[string]pacing{
	NameMe:         {},
	NameDeliveries: {spread: time.Second, gap: 10 * time.Second},
	NameCases:      {spread: time.Second, gap: 10 * time.Second},
	NameJournal:    {spread: 2 * time.Second, gap: 15 * time.Second},
	NameSetup:      {spread: time.Second, gap: 5 * time.Second},
	NameShowing:    {spread: time.Second},
	NameReports:    {spread: time.Second},
	NameAttempts:   {spread: time.Second, gap: 5 * time.Second},
	NameHints:      {spread: time.Second, gap: 5 * time.Second},
	NamePeople:     {spread: 2 * time.Second, gap: 15 * time.Second},
	NameStands:     {spread: time.Second, gap: 5 * time.Second},
	// The analytics move with every answer: read at most every half a minute.
	NameActivity: {spread: 5 * time.Second, gap: 30 * time.Second},
	NameChecks:   {gap: 2 * time.Second},
	NameBoard:    {spread: 3 * time.Second, gap: 5 * time.Second},
	NameTeam:     {spread: 500 * time.Millisecond, gap: 3 * time.Second},
	NameResults:  {spread: 10 * time.Second, gap: 30 * time.Second},
}

const (
	// pulseInterval is how often the pulse is looked at again whatever the inbox says: the banners and the results freeze
	// change by the clock and by an organiser, not by the inbox.
	pulseInterval = 30 * time.Second
	// presenceInterval is how often an open stream of a participant counts as being on the event, as the polls it
	// replaces did.
	presenceInterval = time.Minute
	// checksInterval is how often the checks of one reader are looked at, while a page of theirs watches one.
	checksInterval = 2 * time.Second
)

// The reasons of the last event of a stream the server ends itself.
const (
	byeSession  = "session"
	byeRights   = "rights"
	byeLifetime = "lifetime"
)

type (
	IUseCase interface {
		WatchRun(ctx context.Context, eventID, userID uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error)
		RunViewer(ctx context.Context, eventID, userID uuid.UUID) (bool, error)
		TouchParticipantPresence(ctx context.Context, eventID, userID uuid.UUID) error
		Pulse(ctx context.Context, site siteModel.Site, viewer pulseUseCase.Viewer) (pulseUseCase.View, error)
		WatchInbox(userID uuid.UUID) (<-chan struct{}, func())
		ViewerTeam(ctx context.Context, eventID, userID uuid.UUID) (uuid.UUID, error)
		WatchViewer(ctx context.Context, eventID, userID uuid.UUID) (eventUseCase.ViewerStamps, <-chan eventUseCase.ViewerStamps, func(), error)
		WatchPanelPart(ctx context.Context, eventID uuid.UUID, part eventUseCase.PanelPart) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error)
		WatchStaff(ctx context.Context, eventID uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error)
		SeesJuryReportsOnly(ctx context.Context, eventID, userID uuid.UUID) (bool, error)
		WatchJoin(ctx context.Context, eventID, userID uuid.UUID) (eventUseCase.ViewerStamps, <-chan eventUseCase.ViewerStamps, func(), error)
	}

	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
		StreamSession(ctx *gin.Context) func(context.Context) bool
		Allows(ctx context.Context, userID uuid.UUID, path string, decl authz.Decl, param func(string) string) (bool, error)
	}

	// organisersTeamEntry is the optional use case port behind the «as a participant» view of the organisers.
	organisersTeamEntry interface {
		AsOrganisersTeam(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error)
	}

	// checksWatch is the optional use case port behind NameChecks.
	checksWatch interface {
		CheckRevision(ctx context.Context, userID uuid.UUID) (string, error)
	}

	Handler struct {
		useCase IUseCase
		prot    IProtection
		// site resolves the requesting site into the request context.
		site gin.HandlerFunc
		// The clocks of an open stream; a test shortens them.
		recheck, pulseEvery, presenceEvery, checksEvery, heartbeat time.Duration
	}

	hello struct {
		Revisions map[string]string `json:"Revisions"`
	}
	signal struct {
		Name     string `json:"Name"`
		Rev      string `json:"Rev"`
		SpreadMs int64  `json:"SpreadMs"`
		GapMs    int64  `json:"GapMs"`
	}
	bye struct {
		Reason string `json:"Reason"`
	}

	// source is what one stream watches for some granted names: their revisions at the opening and what tells of the next
	// ones. run returns when the context ends, or true when the caller may no longer read what they stand for.
	source struct {
		revs  map[string]string
		leave func()
		run   func(ctx context.Context, changed func(name, rev string)) (lost bool)
	}
)

func New(useCase IUseCase, prot IProtection, site gin.HandlerFunc) *Handler {
	return &Handler{
		useCase: useCase, prot: prot, site: site,
		recheck: sse.RevalidateInterval, pulseEvery: pulseInterval, presenceEvery: presenceInterval, checksEvery: checksInterval, heartbeat: sse.HeartbeatInterval,
	}
}

// Init mounts the stream under signals/.
func (h *Handler) Init(router *gin.RouterGroup) {
	router.GET("signals/live", h.prot.Route(authz.AnyOf(authz.SourceSelf, authz.NotificationsSelf), h.prot.RequirePermission(rbac.PermNotificationsSelf)), h.site, h.live)
}

// live godoc
// @Summary  The one stream of signals of a site: "read this again"
// @Description  Ask for names in want (run, pulse, me, checks; an approved participant also board, team, results; an organiser also showing, reports, attempts, hints, people, stands, activity, each by the right of its read). The first event, hello, has the revision of every granted name; a name that is unknown or not allowed is left out, and the page keeps asking by itself. Then "signal" {Name, Rev, SpreadMs, GapMs} when a revision moves: read again within SpreadMs, no sooner than GapMs after the last time. A signal carries no data. "bye" {Reason: session, rights, lifetime} precedes the end the server chose; open a new stream and read what differs from its hello. The site is the site query parameter (with event for an event site), or the request Origin.
// @Tags     signals
// @Produce  text/event-stream
// @Param    want   query  string  true   "Comma-separated names"
// @Param    site   query  string  false  "Site; the request Origin when missing"  Enums(main,id,admin,exercises,event)
// @Param    event  query  string  false  "Event id of an event site"
// @Success  200  {string}  string  "SSE hello, signal, bye and heartbeat events"
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /signals/live [get]
func (h *Handler) live(ctx *gin.Context) {
	site, ok := middleware.SiteFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithBadRequest(ctx, errors.New("unknown site"))
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	want := strings.Split(ctx.Query("want"), ",")
	// The request as it came, without the mark: the right of the hidden team is asked anew with it while the stream runs.
	unmarked := ctx.Request.Context()
	// A stream of the participant pages of an organiser watches what a member of their hidden team would. A stream that
	// asks for none of the participant names (the panel) stays the stream of the staff.
	if entry, has := h.useCase.(organisersTeamEntry); has && site.EventID != nil && len(only(want, NameBoard, NameTeam, NameResults)) > 0 &&
		!middleware.AsParticipant(ctx, *site.EventID, entry.AsOrganisersTeam) {
		return
	}
	release, admitted := sse.Streams.Acquire("signals:"+claims.UserID.String(), limits.Get().StreamsPerUser)
	if !admitted {
		response.AbortWithTooManyRequests(ctx, response.StreamRetryAfter)
		return
	}
	defer release()
	flusher, streamCtx, cancel, err := sse.Open(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	defer cancel()
	alive := h.prot.StreamSession(ctx)
	stillPlays := h.stillPlays(unmarked, streamCtx, site.EventID, claims.UserID)

	// Every source is joined before the answer starts, so that hello names exactly what is watched.
	var sources []source
	defer func() {
		for _, s := range sources {
			s.leave()
		}
	}()
	if slices.Contains(want, NameRun) && site.EventID != nil {
		if s, joined := h.runSource(streamCtx, *site.EventID, claims.UserID); joined {
			sources = append(sources, s)
		}
	}
	if slices.Contains(want, NamePulse) {
		if s, joined := h.pulseSource(streamCtx, site, pulseUseCase.Viewer{UserID: &claims.UserID, Role: claims.Role}); joined {
			sources = append(sources, s)
		}
	}

	if slices.Contains(want, NameChecks) && site.EventID == nil {
		if s, joined := h.checksSource(streamCtx, claims.UserID); joined {
			sources = append(sources, s)
		}
	}

	if wanted := only(want, NameBoard, NameTeam, NameResults); len(wanted) > 0 && site.EventID != nil {
		if s, joined := h.viewerSource(streamCtx, *site.EventID, claims.UserID, wanted); joined {
			sources = append(sources, s)
		}
	}

	if slices.Contains(want, NameMe) && site.EventID != nil {
		if s, joined := h.joinSource(streamCtx, *site.EventID, claims.UserID); joined {
			sources = append(sources, s)
		}
	}
	if wanted := only(want, staffNames...); len(wanted) > 0 && site.EventID != nil {
		sources = append(sources, h.staffSources(streamCtx, *site.EventID, claims.UserID, wanted)...)
	}

	sse.WriteHeaders(ctx)
	write := func(event string, data any) {
		body, marshalErr := json.Marshal(data)
		if marshalErr != nil {
			return
		}
		_, _ = fmt.Fprintf(ctx.Writer, "event: %s\ndata: %s\n\n", event, body)
		flusher.Flush()
	}
	opening := hello{Revisions: map[string]string{}}
	for _, s := range sources {
		maps.Copy(opening.Revisions, s.revs)
	}
	write("hello", opening)

	// The sources run beside and hand their signals to this loop, the only writer of the response.
	signals := make(chan signal)
	lost := make(chan struct{}, len(sources))
	runCtx, stop := context.WithCancel(streamCtx)
	var running sync.WaitGroup
	defer running.Wait()
	defer stop()
	for _, s := range sources {
		running.Add(1)
		go func() {
			defer running.Done()
			if s.run(runCtx, func(name, rev string) {
				pace := pacings[name]
				select {
				case signals <- signal{Name: name, Rev: rev, SpreadMs: pace.spread.Milliseconds(), GapMs: pace.gap.Milliseconds()}:
				case <-runCtx.Done():
				}
			}) {
				lost <- struct{}{}
			}
		}()
	}
	heartbeat := time.NewTicker(h.heartbeat)
	defer heartbeat.Stop()
	recheck := time.NewTicker(h.recheck)
	defer recheck.Stop()
	stopping := middleware.Stopping(ctx.Request.Context())
	for {
		select {
		case <-streamCtx.Done():
			if errors.Is(streamCtx.Err(), context.DeadlineExceeded) {
				write("bye", bye{Reason: byeLifetime})
			}
			return
		case <-stopping:
			return
		case <-lost:
			write("bye", bye{Reason: byeRights})
			return
		case s := <-signals:
			write("signal", s)
		case <-recheck.C:
			if !alive(streamCtx) {
				write("bye", bye{Reason: byeSession})
				return
			}
			if !stillPlays() {
				write("bye", bye{Reason: byeRights})
				return
			}
		case <-heartbeat.C:
			sse.Heartbeat(ctx.Writer, flusher)
		}
	}
}

// stillPlays asks, for a stream opened for a member of the hidden team of the organisers, whether the person still is
// one of that team. The mark of the stream is not trusted: the question is put with the request as it came.
func (h *Handler) stillPlays(unmarked, marked context.Context, eventID *uuid.UUID, userID uuid.UUID) func() bool {
	always := func() bool { return true }
	entry, ok := h.useCase.(organisersTeamEntry)
	if !ok || eventID == nil {
		return always
	}
	team, playing := participantModel.HiddenTeamOf(marked, *eventID, userID)
	if !playing {
		return always
	}
	return func() bool {
		now, err := entry.AsOrganisersTeam(unmarked, *eventID, userID)
		if err != nil {
			return marked.Err() != nil
		}
		current, still := participantModel.HiddenTeamOf(now, *eventID, userID)
		return still && current == team
	}
}

// runSource joins the run of the event. It is granted to who may read the run stream (an approved participant, staff),
// each getting the revision of what they see; a participant's open stream also counts as being on the event.
func (h *Handler) runSource(ctx context.Context, eventID, userID uuid.UUID) (source, bool) {
	participant, err := h.useCase.RunViewer(ctx, eventID, userID)
	if err != nil {
		return source{}, false
	}
	current, changes, leave, err := h.useCase.WatchRun(ctx, eventID, userID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Signal stream: cannot watch the run")
		return source{}, false
	}
	run := func(c context.Context, changed func(string, string)) bool {
		recheck := time.NewTicker(h.recheck)
		defer recheck.Stop()
		presence := time.NewTicker(h.presenceEvery)
		defer presence.Stop()
		touch := func() {
			if !participant {
				return
			}
			if touchErr := h.useCase.TouchParticipantPresence(c, eventID, userID); touchErr != nil && c.Err() == nil {
				log.Debug().Err(touchErr).Str("event_id", eventID.String()).Msg("Signal stream: cannot record the presence")
			}
		}
		touch()
		for {
			select {
			case <-c.Done():
				return false
			case next := <-changes:
				changed(NameRun, next.Revision)
			case <-presence.C:
				touch()
			case <-recheck.C:
				// Another kind of viewer now (or none) sees another revision: the new stream learns which.
				now, viewErr := h.useCase.RunViewer(c, eventID, userID)
				if c.Err() == nil && (viewErr != nil || now != participant) {
					return true
				}
			}
		}
	}
	return source{revs: map[string]string{NameRun: current.Revision}, leave: leave, run: run}, true
}

// pulseSource watches what GET /notifications/pulse would answer this viewer of the site: at once after a change of the
// inbox (one poller for everybody), and on its own period for the banners.
func (h *Handler) pulseSource(ctx context.Context, site siteModel.Site, viewer pulseUseCase.Viewer) (source, bool) {
	read := func(c context.Context) (string, error) {
		view, err := h.useCase.Pulse(c, site, viewer)
		if err != nil {
			return "", err
		}
		return pulseRevision(view), nil
	}
	woken, leave := h.useCase.WatchInbox(*viewer.UserID)
	first, err := read(ctx)
	if err != nil {
		leave()
		log.Warn().Err(err).Msg("Signal stream: cannot read the pulse")
		return source{}, false
	}
	run := func(c context.Context, changed func(string, string)) bool {
		ticker := time.NewTicker(h.pulseEvery)
		defer ticker.Stop()
		last := first
		for {
			select {
			case <-c.Done():
				return false
			case <-woken:
			case <-ticker.C:
			}
			next, readErr := read(c)
			if readErr != nil || next == last {
				continue
			}
			last = next
			changed(NamePulse, next)
		}
	}
	return source{revs: map[string]string{NamePulse: first}, leave: leave, run: run}, true
}

// checksSource watches the checks of modules the reader started themselves; what they show is read under the rights of that
// read.
func (h *Handler) checksSource(ctx context.Context, userID uuid.UUID) (source, bool) {
	checks, ok := h.useCase.(checksWatch)
	if !ok {
		return source{}, false
	}
	first, err := checks.CheckRevision(ctx, userID)
	if err != nil {
		return source{}, false
	}
	run := func(c context.Context, changed func(string, string)) bool {
		ticker := time.NewTicker(h.checksEvery)
		defer ticker.Stop()
		for last := first; ; {
			select {
			case <-c.Done():
				return false
			case <-ticker.C:
			}
			if next, readErr := checks.CheckRevision(c, userID); readErr == nil && next != last {
				last = next
				changed(NameChecks, next)
			}
		}
	}
	return source{revs: map[string]string{NameChecks: first}, leave: func() {}, run: run}, true
}

// viewerSource watches what an approved participant's own pages show. Another team (or none) is another reader: the
// stream ends, and the new one learns what it now gets.
func (h *Handler) viewerSource(ctx context.Context, eventID, userID uuid.UUID, wanted []string) (source, bool) {
	team, err := h.useCase.ViewerTeam(ctx, eventID, userID)
	if err != nil {
		return source{}, false
	}
	first, changes, leave, err := h.useCase.WatchViewer(ctx, eventID, userID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Signal stream: cannot watch the participant's pages")
		return source{}, false
	}
	// While a page or a form closes the tasks the stream does not name the board.
	closed := h.tasksClosed(ctx, eventID, userID)
	current := first
	of := func(stamps eventUseCase.ViewerStamps) map[string]string {
		all := map[string]string{NameBoard: stamps.Board, NameTeam: stamps.Team, NameResults: stamps.Results}
		out := make(map[string]string, len(wanted))
		for _, name := range wanted {
			if !closed || name != NameBoard {
				out[name] = all[name]
			}
		}
		return out
	}
	run := func(c context.Context, changed func(string, string)) bool {
		recheck := time.NewTicker(h.recheck)
		defer recheck.Stop()
		last := of(first)
		tell := func() {
			next := of(current)
			for _, name := range wanted {
				if revision, named := next[name]; named && revision != last[name] {
					changed(name, revision)
				}
			}
			last = next
		}
		for {
			select {
			case <-c.Done():
				return false
			case current = <-changes:
				tell()
			case <-recheck.C:
				now, teamErr := h.useCase.ViewerTeam(c, eventID, userID)
				if c.Err() == nil && (teamErr != nil || now != team) {
					return true
				}
				closed = h.tasksClosed(c, eventID, userID)
				tell()
			}
		}
	}
	return source{revs: of(first), leave: leave, run: run}, true
}

// tasksGate is the port that says whether the tasks are still closed for a person.
type tasksGate interface {
	TasksClosed(ctx context.Context, eventID, userID uuid.UUID) (bool, error)
}

// tasksClosed: a failed check counts as closed.
func (h *Handler) tasksClosed(ctx context.Context, eventID, userID uuid.UUID) bool {
	gate, ok := h.useCase.(tasksGate)
	if !ok {
		return false
	}
	closed, err := gate.TasksClosed(ctx, eventID, userID)
	return closed || err != nil
}

// joinSource watches the user's own row of the event, whatever it says.
func (h *Handler) joinSource(ctx context.Context, eventID, userID uuid.UUID) (source, bool) {
	first, changes, leave, err := h.useCase.WatchJoin(ctx, eventID, userID)
	if err != nil {
		log.Warn().Err(err).Str("event_id", eventID.String()).Msg("Signal stream: cannot watch the application")
		return source{}, false
	}
	run := func(c context.Context, changed func(string, string)) bool {
		for {
			select {
			case <-c.Done():
				return false
			case stamps := <-changes:
				changed(NameMe, stamps.Team)
			}
		}
	}
	return source{revs: map[string]string{NameMe: first.Team}, leave: leave, run: run}, true
}

// only is the wanted names among the given ones.
func only(want []string, names ...string) []string {
	return slices.DeleteFunc(slices.Clone(names), func(name string) bool { return !slices.Contains(want, name) })
}

// pulseRevision is an opaque stamp of the answer of the pulse: it moves exactly when that answer does.
func pulseRevision(view pulseUseCase.View) string {
	parts := view.Banners
	if view.Inbox != nil {
		parts += "|" + view.Inbox.Cursor + "|" + strconv.FormatInt(view.Inbox.Unread, 10)
	}
	sum := sha256.Sum256([]byte(parts))
	return hex.EncodeToString(sum[:8])
}
