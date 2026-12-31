package imageRegistryUseCase

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

const (
	googleHost       = "europe-west1-docker.pkg.dev"
	googlePath       = "acme-project/modules/platform"
	googleRepository = googleHost + "/" + googlePath
	googlePush       = `{"type":"service_account","client_email":"writer@acme-project.example","private_key":"push"}`
	googlePull       = `{"type":"service_account","client_email":"reader@acme-project.example","private_key":"pull"}`
)

// googleFixture serves the Google provider from the fake registry, at the path the real client would ask for.
func googleFixture(t *testing.T) *fixture {
	f := newFixture(t, true)
	f.reg.account = imageRegistryModel.GoogleAccount
	f.reg.allow = map[string]bool{googlePush: true, googlePull: true}
	f.uc.newClient = func(p imageRegistryModel.Provider, repository, username, password string) *ociregistry.Client {
		host, path := p.Address(repository)
		if host != googleHost {
			t.Errorf("registry host %q", host)
		}
		return f.reg.newClient(p, path, username, password)
	}
	return f
}

func TestSaveGoogleKeysOnOneLine(t *testing.T) {
	f := googleFixture(t)
	f.empty()
	var written postgres.UpsertImageRegistrySettingsParams
	f.q.EXPECT().UpsertImageRegistrySettings(gomock.Any(), gomock.Any()).
		DoAndReturn(func(_ context.Context, p postgres.UpsertImageRegistrySettingsParams) error { written = p; return nil })

	view, err := f.uc.SaveImageRegistrySettings(context.Background(), SaveSettingsInput{
		Provider: "google", Repository: googleRepository,
		PushToken: strings.ReplaceAll(googlePush, ",", ",\n  ") + "\n", PullToken: googlePull,
	})
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	if f.open(t, written.PushTokenCiphertext, "push") != googlePush || f.open(t, written.PullTokenCiphertext, "pull") != googlePull {
		t.Fatal("the keys are not stored as one line of JSON")
	}
	if written.Provider != "google" || written.Account != "_json_key" || written.Repository != googleRepository {
		t.Fatalf("written row: %+v", written)
	}
	if b, _ := json.Marshal(view); !view.Configured || strings.Contains(string(b), "private_key") {
		t.Fatalf("view: %s", b)
	}
}

func TestSaveGoogleRefusesWhatIsNotAKeyOrARegistry(t *testing.T) {
	f := googleFixture(t)
	f.empty()
	for token, in := range map[string]SaveSettingsInput{
		"push": {Provider: "google", Repository: googleRepository, PushToken: "SECRET-VALUE"},
		"pull": {Provider: "google", Repository: googleRepository, PushToken: googlePush, PullToken: "SECRET-VALUE"},
	} {
		_, err := f.uc.SaveImageRegistrySettings(context.Background(), in)
		if !errors.Is(err, imageRegistryModel.ErrInvalidServiceAccountKey.Err()) || strings.Contains(err.Error(), "SECRET-VALUE") {
			t.Fatalf("%s: %v", token, err)
		}
		if got := publicReason(t, err); got["token"] != token {
			t.Fatalf("%s: context %v", token, got)
		}
	}
	_, err := f.uc.SaveImageRegistrySettings(context.Background(), SaveSettingsInput{
		Provider: "google", Repository: "registry.example.com/" + googlePath, PushToken: googlePush,
	})
	if !errors.Is(err, imageRegistryModel.ErrInvalidSettings.Err()) {
		t.Fatalf("another host: %v", err)
	}
	if len(f.reg.passwords()) != 0 {
		t.Fatal("a refused form reached the registry")
	}
}

func TestGoogleRepositoriesAreNotListed(t *testing.T) {
	f := googleFixture(t)
	_, err := f.uc.ListImageRegistryRepositories(context.Background(), ListRepositoriesInput{Provider: "google", Account: "_json_key", Token: googlePush})
	if !errors.Is(err, imageRegistryModel.ErrInvalidRepositoryListing.Err()) || len(f.adapter.tokens) != 0 {
		t.Fatalf("%v, tokens sent: %d", err, len(f.adapter.tokens))
	}
}

func TestDeployPullsAGoogleImageWithTheReadKey(t *testing.T) {
	f := googleFixture(t)
	f.stored(postgres.ImageRegistrySetting{
		ID: true, Provider: "google", Account: "_json_key", Repository: googleRepository,
		PushTokenCiphertext: f.seal(t, googlePush, "push"), PullTokenCiphertext: f.seal(t, googlePull, "pull"), UpdatedAt: t0,
	})
	client := f.reg.newClient("", googlePath, "_json_key", googlePush)
	digest, err := client.PutManifest(context.Background(), "disk", "application/vnd.oci.image.manifest.v1+json", []byte(`{"schemaVersion":2}`))
	if err != nil {
		t.Fatal(err)
	}
	image := "platform:disk@" + digest
	checked, err := f.uc.checkImages(context.Background(), []string{image})
	if err != nil {
		t.Fatal(err)
	}
	r := checked[image]
	if r.availability.Status != imageRegistryModel.StatusAvailable || r.rewritten != googleRepository+"@"+digest {
		t.Fatalf("got %+v", r)
	}
	if r.credential.Registry != googleHost || r.credential.Username != "_json_key" || r.credential.Password != googlePull {
		t.Fatalf("credential for %s as %s", r.credential.Registry, r.credential.Username)
	}
}
