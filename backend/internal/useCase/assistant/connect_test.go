package assistant_test

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/brain/brainfake"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

// panelRig has no BRAIN_*: the connection is made in the panel only.
func panelRig(t *testing.T) *rig {
	t.Helper()
	return newRig(t, func(d *assistant.Dependencies) {
		d.Config = assistant.Config{}
		d.WatchMin, d.WatchMax, d.AnswerPause = 5*time.Millisecond, 20*time.Millisecond, time.Millisecond
	})
}

func connectTo(f *brainfake.Fake) assistant.ConnectInput {
	return assistant.ConnectInput{Endpoint: f.Endpoint(), GRPCEndpoint: f.GRPCEndpoint(), EnrollmentToken: brainfake.Token, CAPEM: string(f.CAPEM)}
}

func otherBrain(t *testing.T) *brainfake.Fake {
	t.Helper()
	f := brainfake.New()
	t.Cleanup(f.Close)
	return f
}

func closedAddress(t *testing.T) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	return addr
}

var ideas = assistant.Call{Method: http.MethodGet, Path: "/v1/assistant/ideas"}

func TestConnectEnrollsAndTheViewHasNoSecret(t *testing.T) {
	r := panelRig(t)
	ctx := context.Background()
	view, err := r.uc.BrainConnection(ctx, false)
	if err != nil || view.State != assistant.ConnectionOff || view.ConnectedAt != nil {
		t.Fatalf("nothing stored: %+v %v", view, err)
	}
	view, err = r.uc.ConnectBrain(ctx, connectTo(r.fake))
	if err != nil {
		t.Fatal(err)
	}
	if view.State != assistant.ConnectionConnected || view.Error != "" || view.Tenant != brainfake.Tenant || view.Endpoint != r.fake.Endpoint() ||
		view.GRPCEndpoint != r.fake.GRPCEndpoint() || view.CertExpiresAt == nil || view.ConnectedAt == nil || view.CheckedAt == nil {
		t.Fatalf("connected: %+v", view)
	}
	if !r.uc.Enabled(ctx) {
		t.Fatal("enabled")
	}
}

func TestConnectRefusalsAreTypedAndStoreNothing(t *testing.T) {
	r := panelRig(t)
	good := connectTo(r.fake)
	with := func(change func(*assistant.ConnectInput)) assistant.ConnectInput {
		in := good
		change(&in)
		return in
	}
	for name, c := range map[string]struct {
		in   assistant.ConnectInput
		want error
	}{
		"endpoint with a scheme":  {with(func(in *assistant.ConnectInput) { in.Endpoint = "https://brain.test:443" }), assistantModel.ErrBrainEndpoint.Err()},
		"endpoint without a port": {with(func(in *assistant.ConnectInput) { in.Endpoint = "brain.test" }), assistantModel.ErrBrainEndpoint.Err()},
		"bad gRPC endpoint":       {with(func(in *assistant.ConnectInput) { in.GRPCEndpoint = "brain.test:0" }), assistantModel.ErrBrainEndpoint.Err()},
		"no token":                {with(func(in *assistant.ConnectInput) { in.EnrollmentToken = "" }), assistantModel.ErrBrainTokenRefused.Err()},
		"unknown token":           {with(func(in *assistant.ConnectInput) { in.EnrollmentToken = "nope" }), assistantModel.ErrBrainTokenRefused.Err()},
		"CA that is not PEM":      {with(func(in *assistant.ConnectInput) { in.CAPEM = "nope" }), assistantModel.ErrBrainCA.Err()},
		"CA of another brain":     {with(func(in *assistant.ConnectInput) { in.CAPEM = string(otherBrain(t).CAPEM) }), assistantModel.ErrBrainCA.Err()},
		"nothing listens":         {with(func(in *assistant.ConnectInput) { in.Endpoint = closedAddress(t) }), assistantModel.ErrAssistantBrainUnreachable.Err()},
	} {
		if _, err := r.uc.ConnectBrain(context.Background(), c.in); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if _, found, _ := r.store.Current(context.Background()); found {
			t.Fatalf("%s stored a connection", name)
		}
	}
	nokey := newRig(t, func(d *assistant.Dependencies) { d.Cipher = nil })
	if _, err := nokey.uc.ConnectBrain(context.Background(), connectTo(nokey.fake)); !errors.Is(err, assistantModel.ErrBrainSecretsKeyMissing.Err()) || nokey.fake.Enrolls() != 0 {
		t.Fatalf("without the secrets key nothing is sent: %v", err)
	}
}

func TestAReconnectKeepsTheOldConnectionUntilTheNewOneWorks(t *testing.T) {
	r := panelRig(t)
	r.fake.Assistant = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "old") })
	ctx := context.Background()
	if _, err := r.uc.ConnectBrain(ctx, connectTo(r.fake)); err != nil {
		t.Fatal(err)
	}
	next := otherBrain(t)
	next.Assistant = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "new") })
	bad := connectTo(next)
	bad.EnrollmentToken = "nope"
	if _, err := r.uc.ConnectBrain(ctx, bad); !errors.Is(err, assistantModel.ErrBrainTokenRefused.Err()) {
		t.Fatalf("refused: %v", err)
	}
	if got := ask(t, r.uc); got != "old" {
		t.Fatalf("the old connection must keep working: %q", got)
	}
	if view, err := r.uc.ConnectBrain(ctx, connectTo(next)); err != nil || view.Endpoint != next.Endpoint() {
		t.Fatalf("reconnect: %+v %v", view, err)
	}
	if got := ask(t, r.uc); got != "new" {
		t.Fatalf("the new connection at once: %q", got)
	}
}

func ask(t *testing.T, uc *assistant.UseCase) string {
	t.Helper()
	resp, err := uc.Proxy(context.Background(), userOne, ideas)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestTheCheckReportsAnUnreachableBrain(t *testing.T) {
	r := panelRig(t)
	ctx := context.Background()
	if _, err := r.uc.ConnectBrain(ctx, connectTo(r.fake)); err != nil {
		t.Fatal(err)
	}
	r.fake.Close()
	view, err := r.uc.BrainConnection(ctx, false)
	if err != nil || view.State != assistant.ConnectionConnected {
		t.Fatalf("the answer of a minute is kept: %+v %v", view, err)
	}
	r.clock.advance(time.Minute)
	view, err = r.uc.BrainConnection(ctx, false)
	if err != nil || view.State != assistant.ConnectionUnreachable || view.Error != "unreachable" {
		t.Fatalf("checked again: %+v %v", view, err)
	}
}

// A removed connection ends an open stream, on this replica at once and on another one within its trust in the cache;
// the key is gone and the BRAIN_* configuration does not connect again.
func TestDisconnectForgetsTheConnectionForEveryReplica(t *testing.T) {
	r := newRig(t, func(d *assistant.Dependencies) { d.WatchMax = 10 * time.Millisecond })
	r.fake.Assistant = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		<-req.Context().Done()
	})
	ctx := context.Background()
	if _, err := r.uc.BootstrapBrain(ctx); err != nil {
		t.Fatal(err)
	}
	other := assistant.New(assistant.Dependencies{Store: r.store, Cipher: cipher(t, keyA), Subjects: newMemSubjects(), Now: r.clock.now, WatchMax: 10 * time.Millisecond})
	ends := func(uc *assistant.UseCase) <-chan struct{} {
		resp, err := uc.Proxy(ctx, userOne, ideas)
		if err != nil {
			t.Fatal(err)
		}
		done := make(chan struct{})
		go func() {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			close(done)
		}()
		return done
	}
	here, there := ends(r.uc), ends(other)
	if err := r.uc.DisconnectBrain(ctx); err != nil {
		t.Fatal(err)
	}
	wait := func(name string, done <-chan struct{}) {
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			t.Fatalf("the stream %s did not end", name)
		}
	}
	wait("here", here)
	r.clock.advance(time.Minute)
	wait("on the other replica", there)

	for _, uc := range []*assistant.UseCase{r.uc, other} {
		if _, err := uc.Proxy(ctx, userOne, ideas); !errors.Is(err, assistantModel.ErrAssistantUnavailable.Err()) || uc.Enabled(ctx) {
			t.Fatalf("still connected: %v", err)
		}
	}
	mark, found, _ := r.store.Current(ctx)
	if !found || mark.Endpoint != "" || mark.KeyCiphertext != "" || mark.CertPEM != "" || mark.CAPEM != "" {
		t.Fatalf("only the mark stays: %+v", mark)
	}
	if view, err := r.uc.BrainConnection(ctx, false); err != nil || view.State != assistant.ConnectionOff {
		t.Fatalf("off: %+v %v", view, err)
	}
	restarted := newRig(t, func(d *assistant.Dependencies) { d.Store = r.store })
	if ok, err := restarted.uc.BootstrapBrain(ctx); ok || err != nil || restarted.fake.Enrolls() != 0 {
		t.Fatalf("a restart must not connect again: %v %v", ok, err)
	}
}

// The leader's watcher runs before anything is connected: a connection made at run time starts the outbox, a removed one
// stops it.
func TestAConnectionMadeAtRunTimeReachesTheOutboxWatcher(t *testing.T) {
	r := panelRig(t)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); r.uc.WatchOutbox(ctx) }()
	defer func() {
		cancel()
		<-done
	}()
	o := &outboxBrain{t: t, fake: r.fake, frames: []outboxFrame{req(1, "r1", "teleport")}}
	o.push()

	// Connected on another replica: the leader only reads the store.
	other := assistant.New(assistant.Dependencies{Store: r.store, Cipher: cipher(t, keyA), Now: r.clock.now})
	if _, err := other.ConnectBrain(context.Background(), connectTo(r.fake)); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the request is answered", func() bool { return len(o.answered("r1")) == 1 })

	if err := other.DisconnectBrain(context.Background()); err != nil {
		t.Fatal(err)
	}
	r.clock.advance(time.Minute)
	time.Sleep(100 * time.Millisecond)
	streams := o.watchCount()
	o.add(req(2, "r2", "teleport"))
	time.Sleep(100 * time.Millisecond)
	if len(o.answered("r2")) != 0 || o.watchCount() != streams {
		t.Fatalf("the watcher still talks to a removed brain: %v, %d streams", o.answered("r2"), o.watchCount())
	}
}
