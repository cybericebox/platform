package provider

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/pkg/ociregistry"
)

const googleRepo = "europe-west1-docker.pkg.dev/acme-project/modules/platform"

func googleServer(t *testing.T, r *rec, status map[string]int) Adapter {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if q.Header.Get("Authorization") != "Basic "+base64.StdEncoding.EncodeToString([]byte("_json_key:"+tok)) {
			w.Header().Set("WWW-Authenticate", `Basic realm="fake"`)
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if q.Method != http.MethodDelete {
			return
		}
		r.add(q)
		code := status[q.URL.Path[strings.LastIndex(q.URL.Path, "/")+1:]]
		if code == 0 {
			code = http.StatusAccepted
		}
		w.WriteHeader(code)
	}))
	t.Cleanup(srv.Close)
	return NewGoogle(func(host, repository, account, key string) *ociregistry.Client {
		if host != "europe-west1-docker.pkg.dev" {
			t.Errorf("host %q", host)
		}
		return ociregistry.New(ociregistry.Options{Host: strings.TrimPrefix(srv.URL, "http://"), Repository: repository, Username: account, Password: key, Insecure: true, AllowInternal: true})
	})
}

func TestGoogleDeletesEachTag(t *testing.T) {
	r := &rec{}
	a := googleServer(t, r, map[string]int{"gone": http.StatusNotFound})
	if err := a.DeleteTags(context.Background(), "_json_key", tok, googleRepo, []string{"gone", "sha256-aa"}); err != nil {
		t.Fatal(err)
	}
	want := "DELETE /v2/acme-project/modules/platform/manifests/gone,DELETE /v2/acme-project/modules/platform/manifests/sha256-aa"
	if got := strings.Join(r.reqs, ","); got != want {
		t.Fatalf("got %s", got)
	}
	r.noTokenInURL(t)
}

func TestGoogleRefusedDeleteIsReported(t *testing.T) {
	a := googleServer(t, &rec{}, map[string]int{"sha256-aa": http.StatusForbidden})
	err := a.DeleteTags(context.Background(), "_json_key", tok, googleRepo, []string{"sha256-aa"})
	if !errors.Is(err, ociregistry.ErrUnauthorized) || strings.Contains(err.Error(), tok) {
		t.Fatal(err)
	}
	// a digest is no tag: it would delete the whole image
	if err = a.DeleteTags(context.Background(), "_json_key", tok, googleRepo, []string{"sha256:" + strings.Repeat("a", 64)}); !errors.Is(err, ociregistry.ErrInvalidReference) {
		t.Fatal(err)
	}
}

func TestGoogleDoesNotList(t *testing.T) {
	if _, err := Default("google").ListRepositories(context.Background(), "_json_key", tok); !errors.Is(err, errors.ErrUnsupported) {
		t.Fatal(err)
	}
}
