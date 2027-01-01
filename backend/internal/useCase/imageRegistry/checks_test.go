package imageRegistryUseCase

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	inboxUseCase "github.com/cybericebox/platform/backend/internal/useCase/notification/inbox"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

// recordingNotifier records the alerts a check raised.
type recordingNotifier struct {
	mu       sync.Mutex
	broken   []inboxUseCase.RegistryCredentialAlert
	restored []inboxUseCase.RegistryCredentialAlert
	closed   []string
}

func (n *recordingNotifier) RegistryCredentialBroken(_ context.Context, a inboxUseCase.RegistryCredentialAlert) error {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.broken = append(n.broken, a)
	return nil
}

func (n *recordingNotifier) RegistryCredentialRestored(_ context.Context, a inboxUseCase.RegistryCredentialAlert) error {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.restored = append(n.restored, a)
	return nil
}

func (n *recordingNotifier) RegistryCredentialClosed(_ context.Context, key string) error {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.closed = append(n.closed, key)
	return nil
}

// statusRegistry answers every request with one status, switchable: a registry that is down, throttling or
// refusing every credential.
type statusRegistry struct {
	srv    *httptest.Server
	mu     sync.Mutex
	status int
}

func newStatusRegistry(t *testing.T, status int) *statusRegistry {
	s := &statusRegistry{status: status}
	s.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		w.WriteHeader(s.status)
	}))
	t.Cleanup(s.srv.Close)
	return s
}

func (s *statusRegistry) client(repository, username, password string) *ociregistry.Client {
	return ociregistry.New(ociregistry.Options{
		Host: strings.TrimPrefix(s.srv.URL, "http://"), Repository: repository,
		Username: username, Password: password, Insecure: true, AllowInternal: true,
	})
}

func parseCheck(t *testing.T, raw []byte) imageRegistryModel.Check {
	t.Helper()
	c, err := imageRegistryModel.ParseCheck(raw)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

var (
	okAt0     = imageRegistryModel.Check{State: imageRegistryModel.CheckOK, CheckedAt: t0.Add(-6 * time.Hour), AttemptedAt: t0.Add(-6 * time.Hour)}
	brokenAt0 = imageRegistryModel.Check{State: imageRegistryModel.CheckBroken, CheckedAt: t0.Add(-6 * time.Hour), AttemptedAt: t0.Add(-6 * time.Hour), Reason: imageRegistryModel.ReasonUnauthorized}
)

// checked are the earlier results, kept for the named registry ("": none).
func (f *fixture) checked(registry string, push, pull imageRegistryModel.Check) {
	call := f.q.EXPECT().GetImageRegistryChecks(gomock.Any()).AnyTimes()
	if registry == "" {
		call.Return(postgres.ImageRegistryCheck{}, pgx.ErrNoRows)
		return
	}
	p, _ := push.Marshal()
	r, _ := pull.Marshal()
	call.Return(postgres.ImageRegistryCheck{ID: true, Registry: registry, PushCheck: p, PullCheck: r}, nil)
}

const dockerRegistry = "docker.io/acme/platform"

func (f *fixture) expectChecksSaved() *postgres.SaveImageRegistryChecksParams {
	saved := &postgres.SaveImageRegistryChecksParams{}
	f.q.EXPECT().SaveImageRegistryChecks(gomock.Any(), gomock.Any()).
		DoAndReturn(func(_ context.Context, p postgres.SaveImageRegistryChecksParams) error { *saved = p; return nil }).AnyTimes()
	return saved
}

func newCheckFixture(t *testing.T) (*fixture, *recordingNotifier) {
	f := newFixture(t)
	f.set(t, "dockerhub", "acme", "acme/platform", pushToken, pullToken)
	n := &recordingNotifier{}
	f.uc.SetCheckNotifier(n)
	return f, n
}

func TestCheckPlatformWorkingRecordsOKSilently(t *testing.T) {
	f, n := newCheckFixture(t)
	f.checked(dockerRegistry, imageRegistryModel.Check{}, imageRegistryModel.Check{})
	saved := f.expectChecksSaved()

	view, err := f.uc.CheckPlatformRegistry(context.Background())
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	push, pull := parseCheck(t, saved.PushCheck), parseCheck(t, saved.PullCheck)
	want := imageRegistryModel.Check{State: imageRegistryModel.CheckOK, CheckedAt: t0, AttemptedAt: t0}
	if push != want || pull != want {
		t.Fatalf("push %+v pull %+v", push, pull)
	}
	if saved.Registry != dockerRegistry {
		t.Fatalf("the results belong to %q", saved.Registry)
	}
	if len(n.broken)+len(n.restored) != 0 {
		t.Fatalf("a first ok must be silent: %+v", n)
	}
	if view.PushCheck.State != "ok" || view.PullCheck.State != "ok" || view.PushCheck.CheckedAt == nil || !view.PushCheck.CheckedAt.Equal(t0) {
		t.Fatalf("view %+v", view)
	}
}

func TestCheckPlatformRefusedTokenBreaksOnceAndNamesNoToken(t *testing.T) {
	f, n := newCheckFixture(t)
	f.reg.allow[pushToken] = false // revoked
	f.checked(dockerRegistry, okAt0, okAt0)
	saved := f.expectChecksSaved()

	if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatalf("check: %v", err)
	}
	push, pull := parseCheck(t, saved.PushCheck), parseCheck(t, saved.PullCheck)
	if push.State != imageRegistryModel.CheckBroken || push.Reason != imageRegistryModel.ReasonUnauthorized || !push.CheckedAt.Equal(t0) {
		t.Fatalf("push %+v", push)
	}
	if pull.State != imageRegistryModel.CheckOK {
		t.Fatalf("pull %+v", pull)
	}
	if len(n.broken) != 1 || len(n.restored) != 0 {
		t.Fatalf("alerts %+v", n)
	}
	a := n.broken[0]
	if a.Key != "platform_push" || a.Kind != "platform_push" || a.Reason != "unauthorized" || a.Label != "docker.io/acme/platform" {
		t.Fatalf("alert %+v", a)
	}
	raw, _ := json.Marshal(a)
	if strings.Contains(string(raw), pushToken) || strings.Contains(string(raw), pullToken) {
		t.Fatalf("alert carries a token: %s", raw)
	}

	// still broken on the next pass: no second signal
	f2, n2 := newCheckFixture(t)
	f2.reg.allow[pushToken] = false
	f2.checked(dockerRegistry, brokenAt0, okAt0)
	f2.expectChecksSaved()
	if _, err := f2.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(n2.broken)+len(n2.restored) != 0 {
		t.Fatalf("a repeat must be silent: %+v", n2)
	}
}

func TestCheckPlatformRestoredSendsOneRestoredSignal(t *testing.T) {
	f, n := newCheckFixture(t)
	f.checked(dockerRegistry, brokenAt0, imageRegistryModel.Check{})
	saved := f.expectChecksSaved()

	if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := parseCheck(t, saved.PushCheck); got.State != imageRegistryModel.CheckOK || got.Reason != "" {
		t.Fatalf("push %+v", got)
	}
	if len(n.restored) != 1 || n.restored[0].Key != "platform_push" || len(n.broken) != 0 {
		t.Fatalf("alerts %+v", n)
	}
}

func TestCheckPlatformProviderTroubleKeepsThePreviousState(t *testing.T) {
	for name, tc := range map[string]struct {
		status  int
		failure imageRegistryModel.Reason
	}{
		"server error": {http.StatusBadGateway, imageRegistryModel.ReasonUnreachable},
		"throttled":    {http.StatusTooManyRequests, imageRegistryModel.ReasonRateLimited},
	} {
		for _, prev := range []imageRegistryModel.Check{okAt0, brokenAt0} {
			t.Run(name+"/"+string(prev.State), func(t *testing.T) {
				f, n := newCheckFixture(t)
				down := newStatusRegistry(t, tc.status)
				f.uc.newClient = func(_ imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
					return down.client(repository, username, password)
				}
				f.checked(dockerRegistry, prev, prev)
				saved := f.expectChecksSaved()

				if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
					t.Fatalf("a registry in trouble is not an error of the call: %v", err)
				}
				for _, raw := range [][]byte{saved.PushCheck, saved.PullCheck} {
					got := parseCheck(t, raw)
					if got.State != prev.State || !got.CheckedAt.Equal(prev.CheckedAt) || got.Failure != tc.failure || !got.AttemptedAt.Equal(t0) {
						t.Fatalf("%+v", got)
					}
				}
				if len(n.broken)+len(n.restored) != 0 {
					t.Fatalf("no signal for a failed attempt: %+v", n)
				}
			})
		}
	}
}

func TestCheckPlatformForbiddenCountsAsRefused(t *testing.T) {
	f, n := newCheckFixture(t)
	forbidden := newStatusRegistry(t, http.StatusForbidden)
	f.uc.newClient = func(_ imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
		return forbidden.client(repository, username, password)
	}
	f.checked(dockerRegistry, okAt0, okAt0)
	f.expectChecksSaved()
	if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(n.broken) != 2 {
		t.Fatalf("both tokens refused: %+v", n.broken)
	}
}

func TestCheckPlatformWithoutPullTokenChecksPushOnly(t *testing.T) {
	f, n := newCheckFixture(t)
	f.set(t, "dockerhub", "acme", "acme/platform", pushToken, "")
	f.checked(dockerRegistry, okAt0, brokenAt0)
	saved := f.expectChecksSaved()

	if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := parseCheck(t, saved.PullCheck); got != (imageRegistryModel.Check{}) {
		t.Fatalf("pull check must be cleared without a pull token: %+v", got)
	}
	if len(n.restored) != 0 || strings.Join(n.closed, ",") != "platform_pull" {
		t.Fatalf("the alert of a removed read key is closed without a word: %+v", n)
	}
}

// An alert about the keys of an earlier registry has no state to compare with: a first ok closes it quietly.
func TestAFirstOKClosesTheAlertOfAnEarlierRegistry(t *testing.T) {
	f, n := newCheckFixture(t)
	f.checked("ghcr.io/other/platform", brokenAt0, brokenAt0)
	f.expectChecksSaved()
	if _, err := f.uc.CheckPlatformRegistry(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(n.broken)+len(n.restored) != 0 || strings.Join(n.closed, ",") != "platform_push,platform_pull" {
		t.Fatalf("alerts %+v", n)
	}
}

func TestCheckPlatformNotConfigured(t *testing.T) {
	f := newFixture(t)
	if _, err := f.uc.CheckPlatformRegistry(context.Background()); !errors.Is(err, imageRegistryModel.ErrRegistryNotConfigured.Err()) {
		t.Fatalf("err %v", err)
	}
}

// ---- the periodic pass ----

func TestRunRegistryChecksChecksThePlatformKeys(t *testing.T) {
	f, n := newCheckFixture(t)
	f.reg.allow[pullToken] = false
	f.checked(dockerRegistry, okAt0, okAt0)
	f.expectChecksSaved()

	if err := f.uc.RunRegistryChecks(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(n.broken) != 1 || n.broken[0].Key != "platform_pull" {
		t.Fatalf("alerts %+v", n.broken)
	}
}

// A registry that is not set any more leaves no results and no open alerts.
func TestRunRegistryChecksForgetsARegistryThatIsGone(t *testing.T) {
	for _, had := range []int64{0, 1} {
		f := newFixture(t)
		n := &recordingNotifier{}
		f.uc.SetCheckNotifier(n)
		f.q.EXPECT().DeleteImageRegistryChecks(gomock.Any()).Return(had, nil)
		if err := f.uc.RunRegistryChecks(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(n.closed) != int(had)*2 {
			t.Fatalf("had %d: closed %v", had, n.closed)
		}
	}
}
