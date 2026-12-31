package assistant_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/cybericebox/cyber-brain-api/braintest"
	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/gofrs/uuid"
	"google.golang.org/grpc/codes"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

type chatSource struct {
	archive []byte
	err     error
}

func (f *chatSource) ExportTaskVersionForEdit(context.Context, exerciseUseCase.Actor, uuid.UUID, uuid.UUID) ([]byte, error) {
	return f.archive, f.err
}

type v2Rig struct {
	modelUsage *memModelUsage
	*saveRig
	brain    *braintest.Brain
	sessions *memSessions
	tasks    *chatSource
	subjects *memSubjects
}

// newV2Rig connects the platform to a fake brain of the new protocol.
func newV2Rig(t *testing.T) *v2Rig {
	t.Helper()
	return newV2RigWith(t, nil)
}

func newV2RigWith(t *testing.T, mutate func(*assistant.Dependencies)) *v2Rig {
	t.Helper()
	fake := braintest.Start(t)
	line := &timeline{}
	imp := &fakeImporter{line: line, start: exerciseUseCase.ArchiveImportStart{Exercises: []exerciseUseCase.ExerciseView{{ID: taskID}}}}
	files := &fakeFiles{line: line}
	out := &v2Rig{
		saveRig:    &saveRig{line: line, importer: imp, files: files, saves: &memSaves{rows: map[string]assistantModel.Save{}, hash: map[string]string{}}, audit: &auditLog{}},
		modelUsage: &memModelUsage{},
		brain:      fake, subjects: newMemSubjects(), sessions: &memSessions{rows: map[string]string{}, authors: map[string]uuid.UUID{}}, tasks: &chatSource{archive: []byte("source")},
	}
	caFile := filepath.Join(t.TempDir(), "brain-ca.crt")
	if err := os.WriteFile(caFile, fake.CAPEM, 0o600); err != nil {
		t.Fatal(err)
	}
	clockNow := &clock{t: time.Now()}
	r := &rig{store: newMemStore(), clock: clockNow}
	deps := assistant.Dependencies{
		Store: r.store, Cipher: cipher(t, keyA), Subjects: out.subjects, Sessions: out.sessions, Tasks: out.tasks,
		Saves: out.saves, Importer: imp, Files: files, Audit: out.audit.record,
		Config:     assistant.Config{Endpoint: fake.ControllerAddress, GRPCEndpoint: fake.ControllerAddress, EnrollmentToken: fake.Token, CAFile: caFile},
		Now:        clockNow.now,
		ModelUsage: out.modelUsage,
	}
	if mutate != nil {
		mutate(&deps)
	}
	r.uc = assistant.New(deps)
	out.rig = r
	if enrolled, err := r.uc.BootstrapBrain(context.Background()); err != nil || !enrolled {
		t.Fatalf("enroll: %v %v", enrolled, err)
	}
	return out
}

func (r *v2Rig) call(t *testing.T, user uuid.UUID, method, path, body string) (string, error) {
	t.Helper()
	in := assistant.Call{Method: method, Path: path, Header: http.Header{"Content-Type": {"application/json"}}}
	if body != "" {
		in.Body, in.ContentLength = strings.NewReader(body), int64(len(body))
	}
	resp, err := r.uc.Proxy(context.Background(), user, in)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw), nil
}

func (r *v2Rig) open(t *testing.T, body string) string {
	t.Helper()
	raw, err := r.call(t, userOne, http.MethodPost, "/v1/assistant/sessions", body)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]string
	if err = json.Unmarshal([]byte(raw), &out); err != nil || out["id"] == "" || len(out) != 1 {
		t.Fatalf("the page gets the id alone: %q %v", raw, err)
	}
	return out["id"]
}

// frames reads that many event frames of a session, as the page would.
func (r *v2Rig) frames(t *testing.T, id, after string, count int) ([]string, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	resp, err := r.uc.Proxy(ctx, userOne, assistant.Call{
		Method: http.MethodGet, Path: "/v1/assistant/sessions/" + id + "/events", Query: url.Values{"after": {after}},
	})
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("type %q", resp.Header.Get("Content-Type"))
	}
	lines := bufio.NewScanner(resp.Body)
	var frames []string
	var frame strings.Builder
	for len(frames) < count && lines.Scan() {
		if lines.Text() == "" {
			frames = append(frames, frame.String())
			frame.Reset()
			continue
		}
		frame.WriteString(lines.Text() + "\n")
	}
	if len(frames) < count {
		t.Fatalf("%d frames of %d: %v", len(frames), count, lines.Err())
	}
	return frames, nil
}

func TestV2ConnectsAndGivesIdeas(t *testing.T) {
	r := newV2Rig(t)
	view, err := r.uc.BrainConnection(context.Background(), true)
	if err != nil || view.State != assistant.ConnectionConnected || view.Tenant != braintest.Tenant {
		t.Fatalf("%+v %v", view, err)
	}
	r.brain.SetIdeas(&brainv2.Idea{Id: "1", Title: "A web", Text: "text", Kind: "web"})
	raw, err := r.call(t, userOne, http.MethodGet, "/v1/assistant/ideas", "")
	if err != nil || raw != `[{"id":"1","title":"A web","text":"text","kind":"web"}]` {
		t.Fatalf("%q %v", raw, err)
	}
	r.clock.advance(21 * 24 * time.Hour)
	if renewed, renewErr := r.uc.RenewBrainCertificate(context.Background()); renewErr != nil || !renewed {
		t.Fatalf("renewal: %v %v", renewed, renewErr)
	}
}

// replica is another process of the platform over the same stores.
func (r *v2Rig) replica(t *testing.T) *assistant.UseCase {
	return assistant.New(assistant.Dependencies{Store: r.store, Cipher: cipher(t, keyA), Subjects: r.subjects, Sessions: r.sessions, Now: r.clock.now})
}

func (r *v2Rig) knownV2() bool {
	conn, _, _ := r.store.Current(context.Background())
	return conn.SpeaksV2
}

func TestV2KnownOfAConnectionHoldsWhileTheControllerDoesNotAnswer(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")
	if !r.knownV2() {
		t.Fatal("an enrollment at the controller is stored as v2")
	}
	r.brain.FailController(slices.Repeat([]codes.Code{codes.Unavailable}, 100)...)
	resp, err := r.replica(t).Proxy(context.Background(), userOne, assistant.Call{Method: http.MethodPost, Path: "/v1/assistant/sessions/" + id + "/stop"})
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if state, _ := r.brain.Chat(id); state.Stops != 1 {
		t.Fatalf("%+v", state)
	}
}

func TestV2IsFoundInTheBackgroundForABrainThatWasUpdated(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")
	// The connection was made before the brain served v2.
	r.store.mu.Lock()
	for endpoint, conn := range r.store.conns {
		conn.SpeaksV2 = false
		r.store.conns[endpoint] = conn
	}
	r.store.mu.Unlock()
	uc := r.replica(t)
	stop := assistant.Call{Method: http.MethodPost, Path: "/v1/assistant/sessions/" + id + "/stop"}
	deadline := time.Now().Add(10 * time.Second)
	for {
		// The first calls go the old way while the brain is asked beside them.
		if resp, err := uc.Proxy(context.Background(), userOne, stop); err == nil {
			_ = resp.Body.Close()
			if state, _ := r.brain.Chat(id); state.Stops > 0 {
				break
			}
		}
		if time.Now().After(deadline) {
			t.Fatal("never spoke v2")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !r.knownV2() {
		t.Fatal("not stored with the connection")
	}
}

func TestAnOldBrainKeepsItsChatWhileItsControllerPortDoesNotAnswer(t *testing.T) {
	// One address for both, as most connections have, and a gRPC port nothing listens on.
	r := newRig(t, func(d *assistant.Dependencies) { d.Config.GRPCEndpoint = "127.0.0.1:1" })
	r.fake.Assistant = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("[]")) })
	if _, err := r.uc.BootstrapBrain(context.Background()); err != nil {
		t.Fatal(err)
	}
	resp, err := r.uc.Proxy(context.Background(), userOne, assistant.Call{Method: http.MethodGet, Path: "/v1/assistant/ideas"})
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
}

func TestV2ChatOfAnAuthor(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")
	base := "/v1/assistant/sessions/" + id

	if _, err := r.call(t, userOne, http.MethodPost, base+"/messages", `{"text":"a web module"}`); err != nil {
		t.Fatal(err)
	}
	frames, err := r.frames(t, id, "0", 2)
	if err != nil || !strings.HasPrefix(frames[0], "id: 1\nevent: status\n") || !strings.Contains(frames[1], "a web module") {
		t.Fatalf("%q %v", frames, err)
	}
	if _, err = r.call(t, userOne, http.MethodPost, base+"/start", ""); !errors.Is(err, assistantModel.ErrAssistantNotReady.Err()) {
		t.Fatalf("a start without an agreed module: %v", err)
	}
	if _, err = r.brain.Emit(id, cbchat.TypeStatus, cbchat.Status{Status: cbchat.StatusReady}); err != nil {
		t.Fatal(err)
	}
	for _, tail := range []string{"/start", "/stop"} {
		if _, err = r.call(t, userOne, http.MethodPost, base+tail, ""); err != nil {
			t.Fatalf("%s: %v", tail, err)
		}
	}

	var form bytes.Buffer
	writer := multipart.NewWriter(&form)
	part, _ := writer.CreateFormFile("file", "notes.txt")
	_, _ = part.Write([]byte("notes"))
	_ = writer.Close()
	resp, err := r.uc.Proxy(context.Background(), userOne, assistant.Call{
		Method: http.MethodPost, Path: base + "/attachments", Header: http.Header{"Content-Type": {writer.FormDataContentType()}}, Body: &form, ContentLength: -1,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	state, _ := r.brain.Chat(id)
	if state.Starts != 1 || state.Stops != 1 || len(state.Messages) != 1 || len(state.Attachments) != 1 {
		t.Fatalf("%+v", state)
	}
	for attachment := range state.Attachments {
		if _, err = r.call(t, userOne, http.MethodDelete, base+"/attachments/"+attachment, ""); err != nil {
			t.Fatal(err)
		}
	}

	// The chat is its author's alone.
	if _, err = r.call(t, userTwo, http.MethodPost, base+"/stop", ""); !errors.Is(err, assistantModel.ErrAssistantNotFound.Err()) {
		t.Fatalf("somebody else's chat: %v", err)
	}
	if _, err = r.call(t, userOne, http.MethodDelete, base, ""); err != nil {
		t.Fatal(err)
	}
	if state, _ = r.brain.Chat(id); !state.Closed {
		t.Fatal("not closed")
	}
}

func TestV2SleepingChatWakesWhenItIsOpenedOrWrittenToNotOnAReconnection(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")

	r.brain.Sleep(id)
	if _, err := r.frames(t, id, "1", 1); !errors.Is(err, assistantModel.ErrAssistantNotReady.Err()) {
		t.Fatalf("a reconnection wakes nothing: %v", err)
	}
	if state, _ := r.brain.Chat(id); !state.Asleep {
		t.Fatal("woken by a reconnection")
	}
	if _, err := r.frames(t, id, "0", 1); err != nil {
		t.Fatal(err)
	}
	r.brain.Sleep(id)
	// The chat moves: the new address is stored.
	r.brain.Move(id)
	before := r.sessions.rows[id]
	if _, err := r.call(t, userOne, http.MethodPost, "/v1/assistant/sessions/"+id+"/messages", `{"text":"wake up"}`); err != nil {
		t.Fatal(err)
	}
	if state, _ := r.brain.Chat(id); state.Address != r.sessions.rows[id] || r.sessions.rows[id] == before {
		t.Fatalf("stored %q, served at %q", r.sessions.rows[id], state.Address)
	}
}

func TestV2SaveOfTheFinishedModuleAndItsFailure(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")
	if err := r.brain.SetArchive(id, "module.zip", "cib-exercise/2.0", archive); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	r.importer.err = exerciseModel.ErrExerciseForbidden.Err()
	if _, err := r.uc.SaveSession(ctx, actor, id); err == nil {
		t.Fatal("the import fails")
	}
	state, _ := r.brain.Chat(id)
	if len(state.SaveFailures) != 1 || state.SaveFailures[0].Code == "" || state.SaveFailures[0].Message == "" {
		t.Fatalf("%+v", state.SaveFailures)
	}
	r.importer.err = nil
	done, err := r.uc.SaveSession(ctx, actor, id)
	if err != nil || !done {
		t.Fatalf("%v %v", done, err)
	}
	if state, _ = r.brain.Chat(id); len(state.Saved) != 1 || state.Saved[0] != taskID.String() {
		t.Fatalf("%+v", state.Saved)
	}
}

func TestV2EditGivesTheChatTheModuleAsItsSource(t *testing.T) {
	r := newV2Rig(t)
	body := `{"exercise_id":"` + taskID.String() + `","version":"` + taskID.String() + `"}`
	id := r.open(t, body)
	if state, _ := r.brain.Chat(id); !state.WithSource || string(state.Source) != "source" {
		t.Fatalf("%+v", state)
	}
	// A module the author may not edit opens no chat.
	r.tasks.err = exerciseModel.ErrExerciseForbidden.Err()
	before := len(r.sessions.rows)
	if _, err := r.call(t, userOne, http.MethodPost, "/v1/assistant/sessions", body); !errors.Is(err, assistantModel.ErrAssistantEditForbidden.Err()) {
		t.Fatalf("%v", err)
	}
	if len(r.sessions.rows) != before {
		t.Fatal("a session was remembered")
	}
}
