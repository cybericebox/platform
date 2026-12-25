package assistant

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/brain"
	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

const (
	sessionsPath = "/v1/assistant/sessions"
	// sessionKept is how long the place of a session is remembered; the brain ends its sessions far earlier.
	sessionKept = 30 * 24 * time.Hour
	// maxOpenAnswer caps the answer to the opening of a session.
	maxOpenAnswer = 64 << 10
)

// SessionStore remembers where the brain serves each session and whose it is. A session belongs to the author who opened
// it; for anybody else, whatever their rights, it does not exist.
type SessionStore interface {
	Endpoint(ctx context.Context, author uuid.UUID, session string) (endpoint string, found bool, err error)
	Create(ctx context.Context, author uuid.UUID, session, endpoint string, at, expiredBefore time.Time) error
}

// sessionClients are the clients of the session proxies of one connection, made on first use.
type sessionClients struct {
	dial func(endpoint string) (*brain.Client, error)
	mu   sync.Mutex
	open map[string]*brain.Client
}

func (s *sessionClients) at(endpoint string) (*brain.Client, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c, ok := s.open[endpoint]; ok {
		return c, nil
	}
	c, err := s.dial(endpoint)
	if err != nil {
		return nil, err
	}
	if s.open == nil {
		s.open = map[string]*brain.Client{}
	}
	s.open[endpoint] = c
	return c, nil
}

func (s *sessionClients) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.open {
		c.Close()
	}
	s.open = nil
}

// sessionOf is the session a brain path belongs to ("" for none: the ideas, a new session).
func sessionOf(path string) string {
	rest, ok := strings.CutPrefix(path, sessionsPath+"/")
	if !ok {
		return ""
	}
	id, _, _ := strings.Cut(rest, "/")
	return id
}

// clientFor is the client of the call: a session is served where the brain said when it was opened, everything else by the
// controller, the address of the connection. A session of another author is not found.
func (u *UseCase) clientFor(ctx context.Context, c *clients, user uuid.UUID, path string) (*brain.Client, error) {
	id := sessionOf(path)
	if id == "" || u.sessions == nil {
		return c.http, nil
	}
	endpoint, found, err := u.sessions.Endpoint(ctx, user, id)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read where the assistant session is served").Err()
	}
	if !found {
		return nil, assistantModel.ErrAssistantNotFound.Err()
	}
	client, err := c.sessions.at(endpoint)
	if err != nil {
		return nil, assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	return client, nil
}

// opened reads the answer to the opening of a session, remembers where the session is served and whose it is, and gives the answer on
// without that address, which is no business of the page.
func (u *UseCase) opened(ctx context.Context, user uuid.UUID, resp *http.Response) error {
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxOpenAnswer))
	_ = resp.Body.Close()
	if err != nil {
		return assistantModel.ErrAssistantBrainUnreachable.WithError(err).Err()
	}
	var answer map[string]any
	if err = json.Unmarshal(raw, &answer); err != nil {
		return assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	id, _ := answer["id"].(string)
	endpoint, _ := answer["endpoint"].(string)
	if id == "" || !hostPort(endpoint) {
		return assistantModel.ErrAssistantUpstream.WithMessage("Cyber-brain opened a session without its address").Err()
	}
	now := u.now().UTC()
	if err = u.sessions.Create(ctx, user, id, endpoint, now, now.Add(-sessionKept)); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to remember the assistant session").Err()
	}
	delete(answer, "endpoint")
	if raw, err = json.Marshal(answer); err != nil {
		return assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	resp.Body, resp.ContentLength = io.NopCloser(bytes.NewReader(raw)), int64(len(raw))
	resp.Header.Del("Content-Length")
	return nil
}
