package assistant_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	assistantHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/assistant"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

type checkPort struct {
	err     error
	view    assistantUseCase.CheckView
	started assistantUseCase.CheckInput
	actor   uuid.UUID
	stopped int
}

func (p *checkPort) StartCheck(_ context.Context, a exerciseUseCase.Actor, in assistantUseCase.CheckInput) (assistantUseCase.CheckView, error) {
	p.started, p.actor = in, a.UserID
	return p.view, p.err
}
func (p *checkPort) Check(context.Context, exerciseUseCase.Actor, uuid.UUID) (assistantUseCase.CheckView, error) {
	return p.view, p.err
}
func (p *checkPort) StopCheck(context.Context, exerciseUseCase.Actor, uuid.UUID) (assistantUseCase.CheckView, error) {
	p.stopped++
	return p.view, p.err
}

func TestTheCheckOfAModule(t *testing.T) {
	gin.SetMode(gin.TestMode)
	now := time.Now().UTC()
	port := &checkPort{view: assistantUseCase.CheckView{
		Available: true, Changed: true,
		Run: &assistantModel.Run{ID: uuid.Must(uuid.NewV7()), State: assistantModel.RunFinished, AccessClient: "g-secret", DeployID: uuid.Must(uuid.NewV7()), CreatedAt: now},
		Tasks: []assistantModel.SolveCheckTask{
			{Name: "First", State: assistantModel.SolveDone, Outcome: assistantModel.SolveSolved, Tokens: 900, Cost: 0.25, SolverAddress: "solver.example:443", RequestID: "request-secret",
				StartedAt: now, FinishedAt: now.Add(90 * time.Second), Report: []byte(`{"task":"First","steps":[{"number":1,"kind":"shell","label":"nmap","preview":"open"}],"result":{}}`)},
			{Name: "Second", State: assistantModel.SolveDone, Outcome: assistantModel.SolveUnchecked, Reason: assistantModel.SolveReasonWeb},
		},
	}}
	engine := gin.New()
	engine.Use(response.WithErrorHandler)
	assistantHandler.NewCheck(port, protector{}).Init(engine.Group("api"))
	srv := httptest.NewServer(engine)
	t.Cleanup(srv.Close)
	module := uuid.Must(uuid.NewV7())
	base := "/api/exercises/" + module.String() + "/solve-check"

	resp, got := measureCall(t, srv, http.MethodGet, base)
	body := string(got.Data)
	for _, want := range []string{`"Available":true`, `"Changed":true`, `"State":"finished"`, `"Seconds":90`, `"Tokens":900`, `"Cost":0.25`, `"Label":"nmap"`, `"Reason":"web"`} {
		if resp.StatusCode != http.StatusOK || !strings.Contains(body, want) {
			t.Fatalf("%d no %s in %s", resp.StatusCode, want, body)
		}
	}
	for _, secret := range []string{"g-secret", "solver.example", "request-secret"} {
		if strings.Contains(body, secret) {
			t.Fatalf("%s is shown: %s", secret, body)
		}
	}

	version, variant := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	if resp := postJSON(t, srv, base, `{"VersionID":"`+version.String()+`","VariantID":"`+variant.String()+`","SessionID":"chat-1","Tasks":["First"]}`, true); resp.StatusCode != http.StatusAccepted ||
		port.actor != author || port.started.ExerciseID != module || port.started.VersionID != version || port.started.VariantID != variant || port.started.Session != "chat-1" || len(port.started.Tasks) != 1 {
		t.Fatalf("%d %+v", resp.StatusCode, port.started)
	}
	for _, bad := range []string{"", "[1]", `{"VersionID":"x"}`, `{"SessionID":"../other"}`} {
		if resp := postJSON(t, srv, base, bad, true); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%q: %d", bad, resp.StatusCode)
		}
	}
	if resp := postJSON(t, srv, base+"/stop", "", true); resp.StatusCode != http.StatusOK || port.stopped != 1 {
		t.Fatalf("%d %+v", resp.StatusCode, port)
	}
	if resp := postJSON(t, srv, base, "{}", false); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("no session: %d", resp.StatusCode)
	}
	port.err = assistantModel.ErrAssistantCheckActive.Err()
	want := assistantModel.ErrAssistantCheckActive.Err().StatusCode()
	if resp, got := measureCall(t, srv, http.MethodGet, base); resp.StatusCode != want.HTTPCode() || got.Status.Code != want.FullCode() {
		t.Fatalf("%d %+v", resp.StatusCode, got.Status)
	}
}
