package imageRegistryUseCase

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"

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
	f := newFixture(t)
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

// A multi-line key, as it is or in base64, is sent as one line of JSON.
func TestTheGoogleKeysAreCheckedAsOneLine(t *testing.T) {
	lines := strings.ReplaceAll(googlePush, ",", ",\n  ") + "\n"
	for name, push := range map[string]string{"json": lines, "base64": base64.StdEncoding.EncodeToString([]byte(lines))} {
		f := googleFixture(t)
		f.set(t, "google", "", googleRepository, push, googlePull)
		f.checked("", imageRegistryModel.Check{}, imageRegistryModel.Check{})
		f.expectChecksSaved()
		view, err := f.uc.CheckPlatformRegistry(context.Background())
		if err != nil || view.PushCheck.State != "ok" || view.PullCheck.State != "ok" || !view.PullKeySet {
			t.Fatalf("%s: %+v %v", name, view, err)
		}
	}
}

func TestDeployPullsAGoogleImageWithTheReadKey(t *testing.T) {
	f := googleFixture(t)
	f.set(t, "google", "", googleRepository, googlePush, googlePull)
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
