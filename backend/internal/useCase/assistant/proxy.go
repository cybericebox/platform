package assistant

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/brain"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// SubjectHeader names the opaque user the brain binds a chat session to.
const SubjectHeader = "X-Cib-Subject"

// Call is one request to the brain on behalf of a signed-in user.
type Call struct {
	Method string
	// Path is the brain path, starting with /v1/assistant/.
	Path   string
	Query  url.Values
	Header http.Header
	Body   io.Reader
	// ContentLength is the body length, -1 when unknown.
	ContentLength int64
}

// Proxy sends the call to the brain as the user and returns the 2xx response with its body open (the caller closes
// it). Every other outcome is a typed error: the platform's own credentials never produce a 401 for the page.
func (u *UseCase) Proxy(ctx context.Context, user uuid.UUID, call Call) (*http.Response, error) {
	c, err := u.connection(ctx)
	if err != nil {
		return nil, err
	}
	subject, err := u.Subject(ctx, user)
	if err != nil {
		return nil, err
	}
	modern, err := c.v2.speaks(ctx, u.now())
	if err != nil {
		return nil, v2Error(err)
	}
	if modern {
		// Removing or replacing the connection ends the call, an open event stream included.
		ctx, cancel := context.WithCancel(ctx)
		unhook := context.AfterFunc(c.life, cancel)
		release := func() { unhook(); cancel() }
		resp, v2Err := u.proxyV2(ctx, c.v2, user, subject, call)
		if v2Err != nil {
			release()
			return nil, v2Err
		}
		go u.follow(ctx, c)
		resp.Body = &releasingBody{ReadCloser: resp.Body, release: release}
		return resp, nil
	}
	client, err := u.clientFor(ctx, c, user, call.Path)
	if err != nil {
		return nil, err
	}
	header := call.Header.Clone()
	if header == nil {
		header = http.Header{}
	}
	header.Set(SubjectHeader, subject)
	// Removing or replacing the connection ends the call, an open event stream included.
	ctx, cancel := context.WithCancel(ctx)
	unhook := context.AfterFunc(c.life, cancel)
	release := func() { unhook(); cancel() }
	resp, err := client.Do(ctx, brain.Request{
		Method: call.Method, Path: call.Path, Query: call.Query, Header: header, Body: call.Body, ContentLength: call.ContentLength,
	})
	if err != nil {
		release()
		return nil, mapError(err)
	}
	if call.Method == http.MethodPost && call.Path == sessionsPath && u.sessions != nil {
		if err = u.opened(ctx, user, resp); err != nil {
			release()
			return nil, err
		}
	}
	go u.follow(ctx, c)
	resp.Body = &releasingBody{ReadCloser: resp.Body, release: release}
	return resp, nil
}

// releasingBody frees what a proxied answer holds when its body is closed.
type releasingBody struct {
	io.ReadCloser
	release func()
}

func (b *releasingBody) Close() error {
	defer b.release()
	return b.ReadCloser.Close()
}

// mapError turns a brain failure into the platform's typed error by status, never by the text of the message.
func mapError(err error) error {
	var api *brain.APIError
	switch {
	case errors.As(err, &api):
		return mapAPIError(api)
	case errors.Is(err, brain.ErrUnreachable):
		return assistantModel.ErrAssistantBrainUnreachable.WithError(err).Err()
	default:
		return assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
}

// mapAPIError maps the status of a brain error envelope. The stable `error` code refines a status only where the
// platform has a meaning for it (none yet in phase 1); a status without a typed meaning is the generic upstream error.
func mapAPIError(e *brain.APIError) error {
	switch e.Status {
	case http.StatusBadRequest, http.StatusUnsupportedMediaType, http.StatusUnprocessableEntity:
		return assistantModel.ErrAssistantRejected.Err()
	case http.StatusForbidden:
		return assistantModel.ErrAssistantForbidden.Err()
	case http.StatusNotFound:
		return assistantModel.ErrAssistantNotFound.Err()
	case http.StatusConflict:
		return assistantModel.ErrAssistantNotReady.Err()
	case http.StatusGone:
		return assistantModel.ErrAssistantGone.Err()
	}
	// 401 means the brain refused the platform's own certificate or subject: a deployment fault, not a sign-in for the
	// person (which would send them to the sign-in page), so it is an upstream failure like a 5xx or an unknown status.
	log.Warn().Int("status", e.Status).Str("code", e.Code).Msg("Cyber-brain answered with an error that has no typed meaning")
	return assistantModel.ErrAssistantUpstream.WithError(e).Err()
}
