package assistant

// The chat routes of the page over v2: a call in the form of the old protocol is answered from the v2 client, in the
// same form, so the routes, the save and the page stay as they are.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"time"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	cbclient "github.com/cybericebox/cyber-brain-api/client"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/infrastructure/brain"
	"github.com/cybericebox/platform/backend/internal/model"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

const (
	// sourceFormat names the format of the archive of a module the platform gives a chat.
	sourceFormat = "cib-exercise/2.0"
	// eventsOpening is how long the opening of an event stream waits for the chat to refuse it.
	eventsOpening = 2 * time.Second
	ideasPath     = "/v1/assistant/ideas"
)

func answer(status int, contentType string, body io.ReadCloser, length int64) *http.Response {
	header := http.Header{}
	if contentType != "" {
		header.Set("Content-Type", contentType)
	}
	if body == nil {
		body = http.NoBody
	}
	return &http.Response{StatusCode: status, Header: header, Body: body, ContentLength: length}
}

func jsonAnswer(status int, value any) (*http.Response, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	return answer(status, "application/json", io.NopCloser(bytes.NewReader(raw)), int64(len(raw))), nil
}

func accepted() *http.Response { return answer(http.StatusAccepted, "", nil, 0) }

// v2Error turns a failure of the v2 client into the platform's typed error, with the meanings of the old protocol.
func v2Error(err error) error {
	status := 0
	switch {
	case errors.Is(err, cbchat.ErrNotFound):
		status = http.StatusNotFound
	case errors.Is(err, cbchat.ErrGone):
		status = http.StatusGone
	case errors.Is(err, cbchat.ErrNotReady), errors.Is(err, cbchat.ErrBusy), errors.Is(err, cbchat.ErrConflict), errors.Is(err, cbchat.ErrAsleep):
		status = http.StatusConflict
	case errors.Is(err, cbchat.ErrBadRequest), errors.Is(err, cbchat.ErrTooLarge), errors.Is(err, cbchat.ErrUnsupportedFormat), errors.Is(err, cbchat.ErrDigestMismatch):
		status = http.StatusBadRequest
	case errors.Is(err, cbchat.ErrForbidden):
		status = http.StatusForbidden
	case errors.Is(err, cbchat.ErrUnreachable), errors.Is(err, cbchat.ErrUnavailable):
		return assistantModel.ErrAssistantBrainUnreachable.WithError(err).Err()
	default:
		return assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	return mapAPIError(&brain.APIError{Status: status, Code: "v2", Message: err.Error()})
}

// proxyV2 answers one call of the page from a v2 brain.
func (u *UseCase) proxyV2(ctx context.Context, b *v2Brain, user uuid.UUID, subject string, call Call) (*http.Response, error) {
	if call.Method == http.MethodGet && call.Path == ideasPath {
		return u.ideasV2(ctx, b)
	}
	if u.sessions == nil {
		return nil, assistantModel.ErrAssistantUnavailable.Err()
	}
	if call.Method == http.MethodPost && call.Path == sessionsPath {
		return u.openV2(ctx, b, user, subject, call)
	}
	id := sessionOf(call.Path)
	if id == "" {
		return nil, assistantModel.ErrAssistantNotFound.Err()
	}
	handle, err := u.chatV2(ctx, b, user, subject, id)
	if err != nil {
		return nil, err
	}
	tail := strings.TrimPrefix(call.Path, sessionsPath+"/"+id)
	switch {
	case call.Method == http.MethodDelete && tail == "":
		err = handle.Close(ctx)
	case call.Method == http.MethodPost && tail == "/messages":
		var in struct {
			Text string `json:"text"`
		}
		if err = decodeCall(call, &in); err == nil {
			err = handle.Send(ctx, in.Text, "")
		}
	case call.Method == http.MethodPost && tail == "/start":
		err = handle.Start(ctx)
	case call.Method == http.MethodPost && tail == "/stop":
		err = handle.Stop(ctx)
	case call.Method == http.MethodPost && tail == "/attachments":
		err = putAttachmentV2(ctx, handle, call)
	case call.Method == http.MethodDelete && strings.HasPrefix(tail, "/attachments/"):
		err = handle.RemoveAttachment(ctx, strings.TrimPrefix(tail, "/attachments/"))
	case call.Method == http.MethodPost && tail == "/save":
		var in cbchat.SaveRequest
		if err = decodeCall(call, &in); err == nil {
			err = handle.Saved(ctx, in.ExerciseID)
		}
	case call.Method == http.MethodPost && tail == "/save_failed":
		var in cbchat.SaveFailure
		if err = decodeCall(call, &in); err == nil {
			err = handle.SaveFailed(ctx, in)
		}
	case call.Method == http.MethodGet && tail == "/archive":
		return archiveV2(ctx, handle)
	case call.Method == http.MethodGet && tail == "/events":
		return eventsV2(ctx, handle, call)
	default:
		return nil, assistantModel.ErrAssistantNotFound.Err()
	}
	if err != nil {
		return nil, v2Error(err)
	}
	return accepted(), nil
}

func decodeCall(call Call, into any) error {
	if call.Body == nil {
		return cbchat.ErrBadRequest
	}
	if err := json.NewDecoder(io.LimitReader(call.Body, 1<<20)).Decode(into); err != nil {
		return errors.Join(cbchat.ErrBadRequest, err)
	}
	return nil
}

func (u *UseCase) ideasV2(ctx context.Context, b *v2Brain) (*http.Response, error) {
	ideas, err := b.client.ListIdeas(ctx)
	if err != nil {
		return nil, v2Error(err)
	}
	type idea struct {
		ID    string `json:"id"`
		Title string `json:"title"`
		Text  string `json:"text"`
		Kind  string `json:"kind"`
	}
	out := make([]idea, 0, len(ideas))
	for _, i := range ideas {
		out = append(out, idea{ID: i.GetId(), Title: i.GetTitle(), Text: i.GetText(), Kind: i.GetKind()})
	}
	return jsonAnswer(http.StatusOK, out)
}

// chatV2 is the handle of the author's own chat, at the address last given for it.
func (u *UseCase) chatV2(ctx context.Context, b *v2Brain, user uuid.UUID, subject, id string) (*cbclient.Chat, error) {
	address, found, err := u.sessions.Endpoint(ctx, user, id)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read where the assistant session is served").Err()
	}
	if !found {
		return nil, assistantModel.ErrAssistantNotFound.Err()
	}
	handle, err := b.client.Chat(cbclient.ChatRef{ID: id, Subject: subject, Address: address})
	if err != nil {
		return nil, assistantModel.ErrAssistantUpstream.WithError(err).Err()
	}
	detached := context.WithoutCancel(ctx)
	handle.OnAddress(func(ref cbclient.ChatRef) {
		if storeErr := u.rememberSession(detached, user, ref.ID, ref.Address); storeErr != nil {
			log.Error().Err(storeErr).Msg("The new address of an assistant session was not stored")
		}
	})
	return handle, nil
}

func (u *UseCase) rememberSession(ctx context.Context, user uuid.UUID, id, address string) error {
	now := u.now().UTC()
	return u.sessions.Create(ctx, user, id, address, now, now.Add(-sessionKept))
}

// openV2 opens a chat. For the edit of a module the platform takes its archive first, as the author, and gives it to the
// chat: the brain does not ask for it.
func (u *UseCase) openV2(ctx context.Context, b *v2Brain, user uuid.UUID, subject string, call Call) (*http.Response, error) {
	var in struct {
		ExerciseID string `json:"exercise_id"`
		Version    string `json:"version"`
	}
	if err := decodeCall(call, &in); err != nil {
		return nil, v2Error(err)
	}
	var source []byte
	if ref := strings.TrimSpace(in.ExerciseID); ref != "" {
		var err error
		if source, err = u.sourceV2(ctx, user, ref, strings.TrimSpace(in.Version)); err != nil {
			return nil, err
		}
	}
	handle, err := b.client.OpenChat(ctx, subject, cbclient.OpenOptions{WithSource: source != nil})
	if err != nil {
		return nil, v2Error(err)
	}
	ref := handle.Ref()
	if err = u.rememberSession(ctx, user, ref.ID, ref.Address); err != nil {
		err = model.ErrPlatform.WithError(err).WithMessage("Failed to remember the assistant session").Err()
	} else if source != nil {
		if putErr := handle.PutSource(ctx, cbclient.BytesSource(sourceFormat, source)); putErr != nil {
			err = v2Error(putErr)
		}
	}
	if err != nil {
		// A chat the page cannot use is not left behind.
		if closeErr := handle.Close(context.WithoutCancel(ctx)); closeErr != nil {
			log.Warn().Err(closeErr).Msg("A chat that could not be prepared was not closed")
		}
		return nil, err
	}
	return jsonAnswer(http.StatusOK, map[string]string{"id": ref.ID})
}

func (u *UseCase) sourceV2(ctx context.Context, user uuid.UUID, exercise, version string) ([]byte, error) {
	exerciseID, exerciseErr := uuid.FromString(exercise)
	versionID, versionErr := uuid.FromString(version)
	if exerciseErr != nil || versionErr != nil {
		return nil, assistantModel.ErrAssistantRejected.Err()
	}
	if u.tasks == nil {
		return nil, assistantModel.ErrAssistantUnavailable.Err()
	}
	archive, err := u.tasks.ExportTaskVersionForEdit(ctx, exerciseUseCase.Actor{UserID: user}, exerciseID, versionID)
	if err != nil {
		return nil, editTargetError(err)
	}
	return archive, nil
}

// putAttachmentV2 reads the one file of the page's upload, within the limit, and gives it to the chat under an id of its
// own, so a repeat adds nothing.
func putAttachmentV2(ctx context.Context, handle *cbclient.Chat, call Call) error {
	_, params, err := mime.ParseMediaType(call.Header.Get("Content-Type"))
	if err != nil || call.Body == nil {
		return cbchat.ErrBadRequest
	}
	parts := multipart.NewReader(call.Body, params["boundary"])
	for {
		part, partErr := parts.NextPart()
		if partErr != nil {
			return errors.Join(cbchat.ErrBadRequest, partErr)
		}
		if part.FormName() != "file" {
			continue
		}
		data, readErr := io.ReadAll(io.LimitReader(part, cbchat.MaxAttachmentBytes+1))
		if readErr != nil {
			return errors.Join(cbchat.ErrBadRequest, readErr)
		}
		if len(data) > cbchat.MaxAttachmentBytes {
			return cbchat.ErrTooLarge
		}
		_, err = handle.PutAttachment(ctx, "", part.FileName(), func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(data)), nil
		})
		return err
	}
}

func archiveV2(ctx context.Context, handle *cbclient.Chat) (*http.Response, error) {
	archive, err := handle.Archive(ctx)
	if err != nil {
		return nil, v2Error(err)
	}
	resp := answer(http.StatusOK, "application/zip", archive, archive.Size)
	resp.Header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": archive.Name}))
	return resp, nil
}

type eventResult struct {
	event cbchat.Event
	err   error
}

// readEvents follows the chat into a channel that closes when the reading ends.
func readEvents(ctx context.Context, handle *cbclient.Chat, after uint64) <-chan eventResult {
	out := make(chan eventResult)
	go func() {
		defer close(out)
		for event, err := range handle.Events(ctx, after) {
			select {
			case out <- eventResult{event, err}:
			case <-ctx.Done():
				return
			}
		}
	}()
	return out
}

// eventsV2 is the event stream of a chat in the frames the page reads. A page that reads a chat from its start is a person
// opening it, so a sleeping chat is woken; a reconnection of an open page wakes nothing, or an open tab would keep its chat
// awake for ever.
func eventsV2(ctx context.Context, handle *cbclient.Chat, call Call) (*http.Response, error) {
	after, _ := strconv.ParseUint(call.Query.Get("after"), 10, 64)
	ctx, cancel := context.WithCancel(ctx)
	events := readEvents(ctx, handle, after)
	var first *eventResult
	woken := false
	opening := time.NewTimer(eventsOpening)
	defer opening.Stop()
wait:
	for {
		select {
		case result, open := <-events:
			if !open {
				break wait
			}
			if result.err == nil {
				first = &result
				break wait
			}
			notAnswering := errors.Is(result.err, cbchat.ErrAsleep) || errors.Is(result.err, cbchat.ErrUnreachable)
			if notAnswering && after == 0 && !woken {
				woken = true
				if err := handle.Wake(ctx); err != nil {
					cancel()
					return nil, v2Error(err)
				}
				events = readEvents(ctx, handle, after)
				opening.Reset(wakeTimeout)
				continue
			}
			cancel()
			return nil, v2Error(result.err)
		case <-opening.C:
			break wait
		case <-ctx.Done():
			cancel()
			return nil, v2Error(ctx.Err())
		}
	}
	reader, writer := io.Pipe()
	go func() {
		defer cancel()
		write := func(result eventResult) bool {
			if result.err != nil {
				log.Debug().Err(result.err).Msg("Assistant event stream ended with an error")
				return false
			}
			return cbchat.WriteEvent(writer, result.event) == nil
		}
		ok := first == nil || write(*first)
		for ok {
			select {
			case result, open := <-events:
				ok = open && write(result)
			case <-ctx.Done():
				ok = false
			}
		}
		_ = writer.Close()
	}()
	return answer(http.StatusOK, "text/event-stream", &cancelReader{PipeReader: reader, cancel: cancel}, -1), nil
}

type cancelReader struct {
	*io.PipeReader
	cancel context.CancelFunc
}

func (r *cancelReader) Close() error {
	r.cancel()
	return r.PipeReader.Close()
}
