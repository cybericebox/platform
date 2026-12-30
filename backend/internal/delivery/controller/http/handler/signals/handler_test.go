package signals

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/limits"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	siteModel "github.com/cybericebox/platform/backend/internal/model/site"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	pulseUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/pulse"
)

type fake struct {
	mu          sync.Mutex
	participant bool
	refused     bool
	banners     string
	touched     int
	dead        bool

	run    chan eventUseCase.RunSignal
	inbox  chan struct{}
	viewer chan eventUseCase.ViewerStamps
	team   uuid.UUID
	staff  chan eventUseCase.RunSignal
	reads  []string
	jury   bool
	join   chan eventUseCase.ViewerStamps
}

func newFake() *fake {
	return &fake{participant: true, banners: "b1", run: make(chan eventUseCase.RunSignal, 1), inbox: make(chan struct{}, 1), viewer: make(chan eventUseCase.ViewerStamps, 1), team: uuid.Must(uuid.NewV7()), staff: make(chan eventUseCase.RunSignal, 1), join: make(chan eventUseCase.ViewerStamps, 1)}
}

func (f *fake) set(change func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	change()
}

func (f *fake) RunViewer(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.refused {
		return false, errors.New("refused")
	}
	return f.participant, nil
}

func (f *fake) WatchRun(context.Context, uuid.UUID, uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error) {
	return eventUseCase.RunSignal{Revision: "r1"}, f.run, func() {}, nil
}

func (f *fake) TouchParticipantPresence(context.Context, uuid.UUID, uuid.UUID) error {
	f.set(func() { f.touched++ })
	return nil
}

func (f *fake) Pulse(context.Context, siteModel.Site, pulseUseCase.Viewer) (pulseUseCase.View, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return pulseUseCase.View{Banners: f.banners}, nil
}

func (f *fake) WatchInbox(uuid.UUID) (<-chan struct{}, func()) { return f.inbox, func() {} }

func (f *fake) ViewerTeam(context.Context, uuid.UUID, uuid.UUID) (uuid.UUID, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.refused || !f.participant {
		return uuid.Nil, errors.New("refused")
	}
	return f.team, nil
}

func (f *fake) WatchViewer(context.Context, uuid.UUID, uuid.UUID) (eventUseCase.ViewerStamps, <-chan eventUseCase.ViewerStamps, func(), error) {
	return eventUseCase.ViewerStamps{Board: "b1", Team: "t1", Results: "s1"}, f.viewer, func() {}, nil
}

type prot struct{ f *fake }

func (prot) Route(_ authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc { return legacy }

func (prot) RequirePermission(rbac.Permission) gin.HandlerFunc { return func(*gin.Context) {} }

func (p prot) StreamSession(*gin.Context) func(context.Context) bool {
	return func(context.Context) bool {
		p.f.mu.Lock()
		defer p.f.mu.Unlock()
		return !p.f.dead
	}
}

func (f *fake) WatchPanelPart(_ context.Context, _ uuid.UUID, part eventUseCase.PanelPart) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error) {
	return eventUseCase.RunSignal{Revision: string(part)}, make(chan eventUseCase.RunSignal), func() {}, nil
}

func (f *fake) WatchStaff(context.Context, uuid.UUID) (eventUseCase.RunSignal, <-chan eventUseCase.RunSignal, func(), error) {
	return eventUseCase.RunSignal{Revision: "a1 h1 p1 s1 d1"}, f.staff, func() {}, nil
}

func (f *fake) WatchJoin(context.Context, uuid.UUID, uuid.UUID) (eventUseCase.ViewerStamps, <-chan eventUseCase.ViewerStamps, func(), error) {
	return eventUseCase.ViewerStamps{Team: "waiting"}, f.join, func() {}, nil
}

func (f *fake) SeesJuryReportsOnly(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	return f.jury, nil
}

// The reads the fake organiser may make, by the last word of their path.
func (p prot) Allows(_ context.Context, _ uuid.UUID, path string, _ authz.Decl, _ func(string) string) (bool, error) {
	p.f.mu.Lock()
	defer p.f.mu.Unlock()
	_, read, _ := strings.Cut(path, "/manage/")
	return slices.Contains(p.f.reads, read), nil
}

type event struct {
	name, data string
}

// open starts a server with one signed-in viewer of an event site and reads the stream of the given names.
func open(t *testing.T, f *fake, want string) <-chan event {
	t.Helper()
	gin.SetMode(gin.TestMode)
	limits.Set(config.LimitsConfig{StreamsPerUser: 8})
	eventID, userID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	h := New(f, prot{f}, nil)
	h.recheck, h.presenceEvery = 20*time.Millisecond, time.Hour
	router := gin.New()
	router.GET("/signals/live", func(ctx *gin.Context) {
		c := rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: userID, Role: rbac.RoleUser})
		ctx.Request = ctx.Request.WithContext(middleware.ContextWithSite(c, siteModel.Site{Kind: siteModel.Event, EventID: &eventID}))
	}, h.live)
	server := httptest.NewServer(router)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() { cancel(); server.Close() })
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+"/signals/live?want="+want, nil)
	require.NoError(t, err)
	answer, err := server.Client().Do(request)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, answer.StatusCode)
	events := make(chan event, 16)
	go func() {
		defer close(events)
		defer func() { _ = answer.Body.Close() }()
		scanner := bufio.NewScanner(answer.Body)
		var name string
		for scanner.Scan() {
			if value, ok := strings.CutPrefix(scanner.Text(), "event: "); ok {
				name = value
			}
			if value, ok := strings.CutPrefix(scanner.Text(), "data: "); ok && name != "heartbeat" {
				events <- event{name: name, data: value}
			}
		}
	}()
	return events
}

func next(t *testing.T, events <-chan event) event {
	t.Helper()
	select {
	case e := <-events:
		return e
	case <-time.After(5 * time.Second):
		t.Fatal("no event came")
		return event{}
	}
}

func revisions(t *testing.T, e event) map[string]string {
	t.Helper()
	require.Equal(t, "hello", e.name)
	var body hello
	require.NoError(t, json.Unmarshal([]byte(e.data), &body))
	return body.Revisions
}

func TestHelloNamesWhatIsWatchedAndSignalsFollow(t *testing.T) {
	f := newFake()
	events := open(t, f, "run,pulse,unknown")
	opening := revisions(t, next(t, events))
	require.Len(t, opening, 2)
	require.Equal(t, "r1", opening["run"])

	f.run <- eventUseCase.RunSignal{Revision: "r2"}
	require.Equal(t, event{name: "signal", data: `{"Name":"run","Rev":"r2","SpreadMs":0,"GapMs":0}`}, next(t, events))

	// a wake with the same answer says nothing; a changed answer does, with another revision than the first
	f.inbox <- struct{}{}
	f.set(func() { f.banners = "b2" })
	f.inbox <- struct{}{}
	got := next(t, events)
	require.Equal(t, "signal", got.name)
	var body signal
	require.NoError(t, json.Unmarshal([]byte(got.data), &body))
	require.Equal(t, "pulse", body.Name)
	require.NotEqual(t, opening["pulse"], body.Rev)
	require.NotContains(t, got.data, "b2", "a signal carries no data")

	f.mu.Lock()
	defer f.mu.Unlock()
	require.Equal(t, 1, f.touched, "a participant's open stream counts as being on the event")
}

func TestARefusedNameIsLeftOut(t *testing.T) {
	f := newFake()
	f.refused = true
	opening := revisions(t, next(t, open(t, f, "run,pulse")))
	require.NotContains(t, opening, "run")
	require.Contains(t, opening, "pulse")
}

func TestTheNamesOfAParticipant(t *testing.T) {
	f := newFake()
	events := open(t, f, "board,team,results")
	require.Equal(t, map[string]string{"board": "b1", "team": "t1", "results": "s1"}, revisions(t, next(t, events)))
	f.viewer <- eventUseCase.ViewerStamps{Board: "b1", Team: "t1", Results: "s2"}
	require.Equal(t, event{name: "signal", data: `{"Name":"results","Rev":"s2","SpreadMs":10000,"GapMs":30000}`}, next(t, events))
	// another team now: the stream ends, and the next one reads for that team
	f.set(func() { f.team = uuid.Must(uuid.NewV7()) })
	require.Equal(t, "bye", next(t, events).name)

	staff := newFake()
	staff.participant = false
	require.Empty(t, revisions(t, next(t, open(t, staff, "board,team,results"))), "staff are told nothing of a participant's")
}

func TestAnOrganiserHearsWhatItsReadsAllow(t *testing.T) {
	f := newFake()
	f.participant, f.jury = false, true
	f.reads = []string{"solution-attempts", "fairplay/reports"}
	events := open(t, f, "showing,reports,attempts,hints,people,stands,activity")
	require.Equal(t, map[string]string{"reports": "reports-jury", "attempts": "a1"}, revisions(t, next(t, events)))
	// what the reader may not read moves nothing for them
	f.staff <- eventUseCase.RunSignal{Revision: "a1 h2 p2 s2"}
	f.staff <- eventUseCase.RunSignal{Revision: "a2 h2 p2 s2"}
	require.Equal(t, event{name: "signal", data: `{"Name":"attempts","Rev":"a2","SpreadMs":1000,"GapMs":5000}`}, next(t, events))
	// a right taken away ends the stream
	f.set(func() { f.reads = nil })
	require.Equal(t, event{name: "bye", data: `{"Reason":"rights"}`}, next(t, events))

	// a participant holds none of the reads
	require.Empty(t, revisions(t, next(t, open(t, newFake(), "showing,reports,attempts,hints,people,stands,activity"))))
}

func TestAWaitingApplicantHearsTheirOwnRow(t *testing.T) {
	f := newFake()
	f.participant = false
	events := open(t, f, "me,team")
	require.Equal(t, map[string]string{"me": "waiting"}, revisions(t, next(t, events)))
	f.join <- eventUseCase.ViewerStamps{Team: "approved"}
	require.Equal(t, event{name: "signal", data: `{"Name":"me","Rev":"approved","SpreadMs":0,"GapMs":0}`}, next(t, events))
}

func TestStaffAreNotCountedPresent(t *testing.T) {
	f := newFake()
	f.participant = false
	next(t, open(t, f, "run"))
	time.Sleep(50 * time.Millisecond)
	f.mu.Lock()
	defer f.mu.Unlock()
	require.Zero(t, f.touched)
}

func TestTheStreamEndsWithTheSessionAndWithTheRight(t *testing.T) {
	for reason, take := range map[string]func(*fake){
		byeSession: func(f *fake) { f.dead = true },
		byeRights:  func(f *fake) { f.refused = true },
	} {
		t.Run(reason, func(t *testing.T) {
			f := newFake()
			events := open(t, f, "run")
			next(t, events)
			f.set(func() { take(f) })
			require.Equal(t, event{name: "bye", data: `{"Reason":"` + reason + `"}`}, next(t, events))
			select {
			case _, open := <-events:
				require.False(t, open, "the stream ends after bye")
			case <-time.After(5 * time.Second):
				t.Fatal("the stream did not end")
			}
		})
	}
}
