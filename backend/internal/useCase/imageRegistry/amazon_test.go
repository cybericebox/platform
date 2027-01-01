package imageRegistryUseCase

import (
	"context"
	"strings"
	"testing"
	"time"

	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry/provider"
)

const (
	amazonTestHost   = "123456789012.dkr.ecr.eu-west-1.amazonaws.com"
	amazonPath       = "modules/platform"
	amazonRepository = amazonTestHost + "/" + amazonPath
	amazonPush       = "AKIAEXAMPLEWRITER000:secret+of+the+writer"
	amazonPull       = "AKIAEXAMPLEREADER000:secret/of/the/reader"
)

type amazonFixture struct {
	*fixture
	now   time.Time
	made  int
	give  string
	fails error
}

// newAmazonFixture: the registry takes only the temporary passwords "<give><key>", never a key.
func newAmazonFixture(t *testing.T) *amazonFixture {
	f := &amazonFixture{fixture: newFixture(t), now: t0, give: "temporary "}
	f.reg.account = "AWS"
	f.reg.allow = map[string]bool{"temporary " + amazonPush: true, "temporary " + amazonPull: true}
	f.uc.now = func() time.Time { return f.now }
	f.uc.password = func(_ context.Context, host, key string) (provider.Password, error) {
		if host != amazonTestHost {
			t.Errorf("host %q", host)
		}
		f.made++
		return provider.Password{Username: "AWS", Password: f.give + key, ExpiresAt: f.now.Add(12 * time.Hour)}, f.fails
	}
	f.uc.newClient = func(p imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
		_, path := p.Address(repository)
		return f.reg.newClient(p, path, username, password)
	}
	return f
}

func (f *amazonFixture) saved(t *testing.T) string {
	f.set(t, "amazon", "", amazonRepository, amazonPush, amazonPull)
	digest, err := f.reg.newClient("", amazonPath, "AWS", "temporary "+amazonPush).
		PutManifest(context.Background(), "web", "application/vnd.oci.image.manifest.v1+json", []byte(`{"schemaVersion":2}`))
	if err != nil {
		t.Fatal(err)
	}
	return "platform:web@" + digest
}

// The check proves the keys with the passwords made from them; the keys themselves never reach the registry.
func TestTheAmazonKeysAreProvenWithAPassword(t *testing.T) {
	f := newAmazonFixture(t)
	f.saved(t)
	f.checked("", imageRegistryModel.Check{}, imageRegistryModel.Check{})
	f.expectChecksSaved()
	view, err := f.uc.CheckPlatformRegistry(context.Background())
	if err != nil || view.PushCheck.State != "ok" || view.PullCheck.State != "ok" {
		t.Fatalf("%+v %v", view, err)
	}
	for _, p := range f.reg.passwords() {
		if !strings.HasPrefix(p, "temporary ") {
			t.Fatal("a key reached the registry")
		}
	}
	// the read key works, but no lab takes its password
	f.give = strings.Repeat("x", imageRegistryModel.MaxPullPasswordBytes)
	f.reg.allow = map[string]bool{f.give + amazonPush: true, f.give + amazonPull: true}
	view, err = f.uc.CheckPlatformRegistry(context.Background())
	if err != nil || view.PushCheck.State != "ok" || view.PullCheck.Reason != "password_too_long" {
		t.Fatalf("%+v %v", view, err)
	}
}

func TestALabGetsTheTemporaryPasswordOnly(t *testing.T) {
	f := newAmazonFixture(t)
	image := f.saved(t)
	check := func() checkResult {
		t.Helper()
		got, err := f.uc.checkImages(context.Background(), []string{image})
		if err != nil {
			t.Fatal(err)
		}
		return got[image]
	}
	r := check()
	if r.availability.Status != imageRegistryModel.StatusAvailable || r.credential.Registry != amazonTestHost || r.credential.Username != "AWS" || r.credential.Password != "temporary "+amazonPull {
		t.Fatalf("status %v", r.availability)
	}
	check()
	if f.made != 1 {
		t.Fatalf("%d passwords within the hour, want 1", f.made)
	}
	f.now = f.now.Add(passwordReuse)
	check()
	if f.made != 2 {
		t.Fatalf("%d passwords after the hour, want 2: a lab must get most of the 12 hours", f.made)
	}
	f.now, f.fails = f.now.Add(passwordReuse), ociregistry.ErrRateLimited
	if r = check(); r.availability.Reason != imageRegistryModel.ReasonRateLimited || r.credential != nil {
		t.Fatalf("no password: %+v", r.availability)
	}
}

func TestACheckNeverTrustsAKeptPassword(t *testing.T) {
	f := newAmazonFixture(t)
	f.saved(t)
	if _, err := f.uc.PlatformRegistryClient(context.Background(), true); err != nil {
		t.Fatal(err)
	}
	f.fails = ociregistry.ErrUnauthorized
	f.checked("", imageRegistryModel.Check{}, imageRegistryModel.Check{})
	f.expectChecksSaved()
	view, err := f.uc.CheckPlatformRegistry(context.Background())
	if err != nil || view.PushCheck.State != "broken" || view.PullCheck.Reason != "unauthorized" {
		t.Fatalf("%+v %v", view.PushCheck, err)
	}
}
