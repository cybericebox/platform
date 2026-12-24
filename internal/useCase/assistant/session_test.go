package assistant_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"sync"
	"testing"
	"time"

	assistantModel "github.com/cybericebox/backend/internal/model/assistant"
	"github.com/cybericebox/backend/internal/useCase/assistant"
)

type memSessions struct {
	mu   sync.Mutex
	rows map[string]string
}

func (s *memSessions) Endpoint(_ context.Context, session string) (string, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	endpoint, ok := s.rows[session]
	return endpoint, ok, nil
}

func (s *memSessions) Create(_ context.Context, session, endpoint string, _, _ time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rows[session] = endpoint
	return nil
}

func TestASessionIsServedWhereTheBrainSaid(t *testing.T) {
	store := &memSessions{rows: map[string]string{}}
	r := enrolledRig(t, func(d *assistant.Dependencies) { d.Sessions = store })
	ctx := context.Background()
	announced := r.fake.Endpoint()
	var paths []string
	r.fake.Assistant = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		paths = append(paths, req.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"id":"s1","endpoint":"`+announced+`"}`)
	})
	open := assistant.Call{Method: http.MethodPost, Path: "/v1/assistant/sessions"}
	send := assistant.Call{Method: http.MethodPost, Path: "/v1/assistant/sessions/s1/messages"}

	resp, err := r.uc.Proxy(ctx, userOne, open)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if string(body) != `{"id":"s1"}` || store.rows["s1"] != announced {
		t.Fatalf("page got %s, remembered %q", body, store.rows["s1"])
	}
	if resp, err = r.uc.Proxy(ctx, userOne, send); err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if len(paths) != 2 || paths[1] != send.Path {
		t.Fatalf("calls: %v", paths)
	}

	// Another place is followed too: nothing answers there, and the controller is not asked instead.
	store.rows["s1"] = "127.0.0.1:1"
	if _, err = r.uc.Proxy(ctx, userOne, send); !errors.Is(err, assistantModel.ErrAssistantBrainUnreachable.Err()) || len(paths) != 2 {
		t.Fatalf("a session elsewhere: %v %v", err, paths)
	}
	unknown := assistant.Call{Method: http.MethodPost, Path: "/v1/assistant/sessions/other/messages"}
	if _, err = r.uc.Proxy(ctx, userOne, unknown); !errors.Is(err, assistantModel.ErrAssistantNotFound.Err()) {
		t.Fatalf("an unknown session: %v", err)
	}
	announced = "https://elsewhere/path"
	if _, err = r.uc.Proxy(ctx, userOne, open); !errors.Is(err, assistantModel.ErrAssistantUpstream.Err()) {
		t.Fatalf("a malformed address: %v", err)
	}
}
