package imageRegistryUseCase

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
)

// hangingRegistry never answers until the client gives up.
func hangingRegistry(t *testing.T) string {
	done := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-done:
		}
	}))
	t.Cleanup(srv.Close)
	t.Cleanup(func() { close(done) })
	return strings.TrimPrefix(srv.URL, "http://")
}

func TestARegistryThatHangsIsUnreachable(t *testing.T) {
	ctx := context.Background()
	t.Run("per request timeout", func(t *testing.T) {
		f := newAccessFixture(t, true, func(d *Dependencies) { d.HeadTimeout = 50 * time.Millisecond })
		img := hangingRegistry(t) + "/acme/app:1"
		start := time.Now()
		av, err := f.uc.CheckImageAvailability(ctx, []string{img})
		if err != nil || len(av) != 1 || av[0].Reason != imageRegistryModel.ReasonUnreachable {
			t.Fatalf("got %v %v", av, err)
		}
		if time.Since(start) > 5*time.Second {
			t.Fatal("the timeout was not applied")
		}
	})
	t.Run("overall deadline", func(t *testing.T) {
		f := newAccessFixture(t, true, func(d *Dependencies) { d.HeadTimeout = time.Minute; d.CallTimeout = 80 * time.Millisecond })
		host := hangingRegistry(t)
		var images []string
		for i := range 20 {
			images = append(images, fmt.Sprintf("%s/acme/app:%d", host, i))
		}
		start := time.Now()
		got, err := f.uc.PrepareDeployImages(ctx, topo(images...))
		if !errors.Is(err, imageRegistryModel.ErrImagesUnavailable.Err()) || len(got.Unavailable) != 20 {
			t.Fatalf("got %+v %v", got.Unavailable, err)
		}
		for _, a := range got.Unavailable {
			if a.Reason != imageRegistryModel.ReasonUnreachable {
				t.Fatalf("got %v", got.Unavailable)
			}
		}
		if time.Since(start) > 5*time.Second {
			t.Fatal("the overall deadline was not applied")
		}
	})
	t.Run("a cancelled caller gets the context error", func(t *testing.T) {
		f := newAccessFixture(t, true, func(d *Dependencies) { d.HeadTimeout = time.Minute })
		img := hangingRegistry(t) + "/acme/app:1"
		cctx, cancel := context.WithCancel(ctx)
		time.AfterFunc(50*time.Millisecond, cancel)
		if _, err := f.uc.CheckImageAvailability(cctx, []string{img}); !errors.Is(err, context.Canceled) {
			t.Fatalf("want context.Canceled, got %v", err)
		}
		if _, err := f.uc.PrepareDeployImages(cctx, topo(img)); !errors.Is(err, context.Canceled) {
			t.Fatalf("prepare: want context.Canceled, got %v", err)
		}
	})
}
