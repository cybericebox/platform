package imageRegistryUseCase

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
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
	f := &amazonFixture{fixture: newFixture(t, true), now: t0, give: "temporary "}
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
	f.stored(postgres.ImageRegistrySetting{
		ID: true, Provider: "amazon", Account: "AWS", Repository: amazonRepository,
		PushTokenCiphertext: f.seal(t, amazonPush, "push"), PullTokenCiphertext: f.seal(t, amazonPull, "pull"), UpdatedAt: t0,
	})
	digest, err := f.reg.newClient("", amazonPath, "AWS", "temporary "+amazonPush).
		PutManifest(context.Background(), "web", "application/vnd.oci.image.manifest.v1+json", []byte(`{"schemaVersion":2}`))
	if err != nil {
		t.Fatal(err)
	}
	return "platform:web@" + digest
}

var amazonInput = SaveSettingsInput{Provider: "amazon", Repository: amazonRepository, PushToken: amazonPush, PullToken: amazonPull}

func TestSaveAmazonKeepsTheKeysAndProvesThemWithAPassword(t *testing.T) {
	f := newAmazonFixture(t)
	f.empty()
	var written postgres.UpsertImageRegistrySettingsParams
	f.q.EXPECT().UpsertImageRegistrySettings(gomock.Any(), gomock.Any()).
		DoAndReturn(func(_ context.Context, p postgres.UpsertImageRegistrySettingsParams) error { written = p; return nil })
	if _, err := f.uc.SaveImageRegistrySettings(context.Background(), amazonInput); err != nil {
		t.Fatal(err)
	}
	if f.open(t, written.PushTokenCiphertext, "push") != amazonPush || f.open(t, written.PullTokenCiphertext, "pull") != amazonPull || written.Account != "AWS" {
		t.Fatal("the keys are stored, not the passwords")
	}
	for _, p := range f.reg.passwords() {
		if !strings.HasPrefix(p, "temporary ") {
			t.Fatal("a key reached the registry")
		}
	}
}

func TestSaveAmazonRefusals(t *testing.T) {
	f := newAmazonFixture(t)
	f.empty()
	save := func(change func(*SaveSettingsInput)) error {
		in := amazonInput
		change(&in)
		_, err := f.uc.SaveImageRegistrySettings(context.Background(), in)
		return err
	}
	err := save(func(in *SaveSettingsInput) { in.PullToken = "ASIAEXAMPLEEXAMPLE00:SECRET-VALUE-SECRET" })
	if !errors.Is(err, imageRegistryModel.ErrInvalidAccessKey.Err()) || publicReason(t, err)["token"] != "pull" || strings.Contains(err.Error(), "SECRET-VALUE") {
		t.Fatalf("a temporary key: %v", err)
	}
	if err = save(func(in *SaveSettingsInput) { in.Repository = "registry.example.com/" + amazonPath }); !errors.Is(err, imageRegistryModel.ErrInvalidSettings.Err()) || f.made != 0 {
		t.Fatalf("another host: %v", err)
	}
	f.fails = ociregistry.ErrUnauthorized
	if err = save(func(*SaveSettingsInput) {}); publicReason(t, err)["reason"] != "unauthorized" || publicReason(t, err)["token"] != "push" {
		t.Fatalf("a refused key: %v", err)
	}
	f.fails, f.give = nil, strings.Repeat("x", imageRegistryModel.MaxPullPasswordBytes)
	f.reg.allow = map[string]bool{f.give + amazonPush: true, f.give + amazonPull: true}
	if err = save(func(*SaveSettingsInput) {}); !errors.Is(err, imageRegistryModel.ErrPullPasswordTooLong.Err()) {
		t.Fatalf("a password no lab takes: %v", err)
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
	if _, _, err := f.uc.PlatformRegistryClient(context.Background(), true); err != nil {
		t.Fatal(err)
	}
	f.fails = ociregistry.ErrUnauthorized
	f.q.EXPECT().UpdateImageRegistryChecks(gomock.Any(), gomock.Any()).Return(int64(1), nil)
	view, err := f.uc.CheckPlatformRegistry(context.Background())
	if err != nil || view.PushCheck.State != "broken" || view.PullCheck.Reason != "unauthorized" {
		t.Fatalf("%+v %v", view.PushCheck, err)
	}
}
