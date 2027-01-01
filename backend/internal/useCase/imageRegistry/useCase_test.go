package imageRegistryUseCase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-containerregistry/pkg/registry"
	"github.com/rs/zerolog"
	zlog "github.com/rs/zerolog/log"
	"go.uber.org/mock/gomock"

	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	"github.com/cybericebox/platform/backend/internal/model/errorJournal"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry/provider"
)

var t0 = time.Date(2026, 10, 17, 9, 0, 0, 0, time.UTC)

const (
	pushToken = "push-token-fixed"
	pullToken = "pull-token-fixed"
)

// fakeRegistry is an in-process registry behind basic auth: the account
// "acme" with the push or the pull token is accepted; it records the
// passwords it saw.
type fakeRegistry struct {
	srv   *httptest.Server
	mu    sync.Mutex
	seen  []string
	allow map[string]bool
	// account is the user name accepted with them.
	account string
	// gone answers 404 for a request path ending in one of these (a blob lost from the registry).
	gone map[string]bool
	// immutable refuses a manifest PUT under a tag that already exists with 403 DENIED, as a Docker Hub repository
	// with immutable tags does; puts counts the manifest PUTs and tags remembers the tags that exist.
	immutable bool
	puts      int
	tags      map[string]bool
}

func newFakeRegistry(t *testing.T) *fakeRegistry {
	f := &fakeRegistry{account: "acme", allow: map[string]bool{pushToken: true, pullToken: true}, gone: map[string]bool{}, tags: map[string]bool{}}
	inner := registry.New(registry.Logger(log.New(io.Discard, "", 0)))
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, p, ok := r.BasicAuth()
		if ok {
			f.mu.Lock()
			f.seen = append(f.seen, p)
			f.mu.Unlock()
		}
		if !ok || u != f.account || !f.allow[p] {
			w.Header().Set("WWW-Authenticate", `Basic realm="fake"`)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		f.mu.Lock()
		if r.Method == http.MethodPut && strings.Contains(r.URL.Path, "/manifests/") {
			f.puts++
			if f.immutable && f.tags[r.URL.Path] {
				f.mu.Unlock()
				w.WriteHeader(http.StatusForbidden)
				_, _ = w.Write([]byte(`{"errors":[{"code":"DENIED","message":"The tag cannot be updated due to immutability settings"}]}`))
				return
			}
			f.tags[r.URL.Path] = true
		}
		gone := false
		for suffix := range f.gone {
			gone = gone || strings.HasSuffix(r.URL.Path, suffix)
		}
		f.mu.Unlock()
		if gone {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		inner.ServeHTTP(w, r)
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeRegistry) putCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.puts
}

func (f *fakeRegistry) passwords() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.seen...)
}

func (f *fakeRegistry) newClient(_ imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
	return ociregistry.New(ociregistry.Options{
		Host: strings.TrimPrefix(f.srv.URL, "http://"), Repository: repository,
		Username: username, Password: password, Insecure: true, AllowInternal: true,
	})
}

type fakeAdapter struct{}

func (a *fakeAdapter) DeleteTags(context.Context, string, string, string, []string) error { return nil }

type fixture struct {
	uc      *ImageRegistryUseCase
	q       *postgresMocks.MockQuerier
	reg     *fakeRegistry
	adapter *fakeAdapter
}

// newFixture is the use case with no registry set.
func newFixture(t *testing.T) *fixture {
	ctrl := gomock.NewController(t)
	f := &fixture{q: postgresMocks.NewMockQuerier(ctrl), reg: newFakeRegistry(t), adapter: &fakeAdapter{}}
	f.uc = New(Dependencies{
		Repo:      f.q,
		NewClient: f.reg.newClient,
		Adapter:   func(imageRegistryModel.Provider) provider.Adapter { return f.adapter },
		Now:       func() time.Time { return t0 },
	})
	return f
}

// set is the registry the server starts with; pull may be "".
func (f *fixture) set(t *testing.T, provider, account, repository, push, pull string) {
	t.Helper()
	s, err := imageRegistryModel.NewSettings(provider, account, repository, imageRegistryModel.NewKey(push), imageRegistryModel.NewKey(pull))
	if err != nil {
		t.Fatal(err)
	}
	f.uc.settings = s
}

func publicReason(t *testing.T, e error) map[string]any {
	t.Helper()
	var pe interface{ PublicContext() map[string]any }
	if !errors.As(e, &pe) {
		t.Fatalf("not an app error: %T %v", e, e)
	}
	return pe.PublicContext()
}

func TestTheViewShowsWhereAndNeverAKey(t *testing.T) {
	f := newFixture(t)
	f.set(t, "dockerhub", "acme", "acme/platform", pushToken, "")
	f.checked("docker.io/acme/platform", okAt0, imageRegistryModel.Check{})
	view, err := f.uc.GetImageRegistrySettings(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(view)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if strings.Join(keys, ",") != "Configured,Provider,PullCheck,PullKeySet,PushCheck,Repository" {
		t.Fatalf("view fields %v", keys)
	}
	if strings.Contains(string(b), pushToken) || !view.Configured || view.PullKeySet || view.Repository != "acme/platform" || view.PushCheck.State != "ok" {
		t.Fatalf("view %s", b)
	}
}

func TestTheViewWithNoRegistry(t *testing.T) {
	view, err := newFixture(t).uc.GetImageRegistrySettings(context.Background()) // no query is expected
	if err != nil || view != (SettingsView{}) {
		t.Fatalf("view %+v err %v", view, err)
	}
}

// The results of an earlier registry are not shown as the results of this one.
func TestTheViewDropsTheResultsOfAnotherRegistry(t *testing.T) {
	f := newFixture(t)
	f.set(t, "ghcr", "acme", "acme/platform", pushToken, "")
	f.checked("docker.io/acme/platform", okAt0, okAt0)
	view, err := f.uc.GetImageRegistrySettings(context.Background())
	if err != nil || !view.Configured || view.PushCheck != (CheckView{}) {
		t.Fatalf("view %+v err %v", view, err)
	}
}

func TestPlatformClient(t *testing.T) {
	ctx := context.Background()
	t.Run("no registry set", func(t *testing.T) {
		f := newFixture(t)
		if _, err := f.uc.PlatformRegistryClient(ctx, true); !errors.Is(err, imageRegistryModel.ErrRegistryNotConfigured.Err()) {
			t.Fatalf("got %v", err)
		}
	})
	for _, c := range []struct{ name, pull, reads string }{{"a read key", pullToken, pullToken}, {"the write key reads", "", pushToken}} {
		t.Run(c.name, func(t *testing.T) {
			f := newFixture(t)
			f.set(t, "dockerhub", "acme", "acme/platform", pushToken, c.pull)
			push, err := f.uc.PlatformRegistryClient(ctx, true)
			if err != nil {
				t.Fatal(err)
			}
			if err = push.Ping(ctx); err != nil {
				t.Fatalf("push ping: %v", err)
			}
			pull, err := f.uc.PlatformRegistryClient(ctx, false)
			if err != nil {
				t.Fatal(err)
			}
			if err = pull.PingPull(ctx); err != nil {
				t.Fatalf("pull ping: %v", err)
			}
			if seen := f.reg.passwords(); seen[0] != pushToken || seen[len(seen)-1] != c.reads {
				t.Fatalf("keys used %v", seen)
			}
		})
	}
}

func TestRequireImageUploads(t *testing.T) {
	f := newFixture(t)
	if err := f.uc.RequireImageUploads(context.Background()); !errors.Is(err, imageRegistryModel.ErrRegistryNotConfigured.Err()) {
		t.Fatalf("no registry set: %v", err)
	}
	f.set(t, "ghcr", "acme", "acme/tasks", pushToken, "")
	if err := f.uc.RequireImageUploads(context.Background()); err != nil {
		t.Fatalf("set: %v", err)
	}
}

// A key that is no key of its provider never leaves the server: every use of it is the refusal of the registry, and neither
// the errors, nor the log, nor the error journal, nor the stored results carry a part of it.
func TestARegistryKeyIsNeverShown(t *testing.T) {
	const wrong = "SECRET-VALUE-OF-A-KEY"
	var logged bytes.Buffer
	before := zlog.Logger
	zlog.Logger = zerolog.New(&logged)
	journal := &recordingJournal{}
	errorJournal.SetReporter(journal)
	t.Cleanup(func() { zlog.Logger = before; errorJournal.SetReporter(nil) })

	for name, c := range map[string]struct {
		provider, account, repository string
		reached                       bool
		reason                        string
	}{
		"refused by the registry":         {"dockerhub", "acme", "acme/platform", true, "unauthorized"},
		"not in the form of the provider": {"google", "", googleRepository, false, "invalid_key"},
	} {
		t.Run(name, func(t *testing.T) {
			f, n := newCheckFixture(t)
			f.set(t, c.provider, c.account, c.repository, wrong, wrong)
			f.uc.newClient = func(_ imageRegistryModel.Provider, _, username, password string) *ociregistry.Client {
				return f.reg.newClient("", "acme/platform", username, password)
			}
			f.checked("", imageRegistryModel.Check{}, imageRegistryModel.Check{})
			saved := f.expectChecksSaved()
			ctx := context.Background()

			view, err := f.uc.CheckPlatformRegistry(ctx)
			if err != nil || view.PushCheck.State != "broken" || view.PushCheck.Reason != c.reason || view.PullCheck.Reason != c.reason {
				t.Fatalf("view %+v err %v", view, err)
			}
			_, clientErr := f.uc.PlatformRegistryClient(ctx, true)
			_, missingErr := f.uc.MissingBlobs(ctx, []string{missingDigest})
			if missingErr == nil {
				t.Fatal("a refused key must fail the upload")
			}
			images, err := f.uc.CheckImageAvailability(ctx, []string{"platform:web@" + missingDigest})
			if err != nil || len(images) != 1 || images[0].Reason != imageRegistryModel.ReasonUnauthorized {
				t.Fatalf("images %+v err %v", images, err)
			}
			if reached := len(f.reg.passwords()) > 0; reached != c.reached {
				t.Fatalf("the registry was asked: %v", reached)
			}
			if len(journal.events) == 0 {
				t.Fatal("a key that does not work is written to the error journal")
			}
			shown := fmt.Sprintf("%+v %v %v %+v %s %s %+v %+v %s", view, clientErr, missingErr, images, saved.PushCheck, saved.PullCheck, n.broken, journal.events, logged.String())
			if strings.Contains(shown, "SECRET-VALUE") {
				t.Fatalf("a part of the key is shown: %s", shown)
			}
		})
	}
}

type recordingJournal struct{ events []errorJournal.Event }

func (j *recordingJournal) Report(e errorJournal.Event) { j.events = append(j.events, e) }
