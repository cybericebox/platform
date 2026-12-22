package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventHandler "github.com/cybericebox/backend/internal/delivery/controller/http/handler/event"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type fairPlayHTTPUC struct {
	eventHandler.IUseCase
	filter   eventUseCase.FairPlayCaseFilter
	limit    int
	decided  eventUseCase.DecideFairPlayCaseInput
	revised  eventUseCase.DecideFairPlayCaseInput
	decider  uuid.UUID
	timeline [2]uuid.UUID
	err      error
}

func (u *fairPlayHTTPUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }
func (u *fairPlayHTTPUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error   { return nil }

func (u *fairPlayHTTPUC) ListFairPlayCases(_ context.Context, _ uuid.UUID, f eventUseCase.FairPlayCaseFilter, limit int) ([]eventUseCase.FairPlayCaseView, error) {
	u.filter, u.limit = f, limit
	out := 1
	return []eventUseCase.FairPlayCaseView{{ID: uuid.Must(uuid.NewV7()), Rule: "foreign_flag", Level: "strong", Status: "decided", Outcome: &out,
		Teams: []eventUseCase.FairPlayCaseTeamView{{ID: uuid.Must(uuid.NewV7()), Role: "subject", Name: "Blue"}}, FactCount: 2}}, nil
}

func (u *fairPlayHTTPUC) GetFairPlayCase(_ context.Context, _, caseID uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	if u.err != nil {
		return eventUseCase.FairPlayCaseDetailView{}, u.err
	}
	return eventUseCase.FairPlayCaseDetailView{FairPlayCaseView: eventUseCase.FairPlayCaseView{ID: caseID, Rule: "rare_wrong"},
		Facts: []eventUseCase.FairPlayCaseFactView{{Kind: "rare_wrong_shared", At: time.Now(), Payload: json.RawMessage(`{"value":"x"}`)}}}, nil
}

func (u *fairPlayHTTPUC) DecideFairPlayCase(_ context.Context, _, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	u.decided, u.decider = in, by
	return eventUseCase.FairPlayCaseDetailView{FairPlayCaseView: eventUseCase.FairPlayCaseView{ID: caseID, Status: "decided"}}, u.err
}

func (u *fairPlayHTTPUC) ReviseFairPlayCase(_ context.Context, _, caseID uuid.UUID, in eventUseCase.DecideFairPlayCaseInput, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	u.revised, u.decider = in, by
	return eventUseCase.FairPlayCaseDetailView{FairPlayCaseView: eventUseCase.FairPlayCaseView{ID: caseID, Status: "decided"}}, u.err
}

func (u *fairPlayHTTPUC) FairPlayTimeline(_ context.Context, _, a, b uuid.UUID) ([]eventUseCase.FairPlayTimelineRow, error) {
	u.timeline = [2]uuid.UUID{a, b}
	return []eventUseCase.FairPlayTimelineRow{}, nil
}

func TestFairPlayRoutes(t *testing.T) {
	actor, eventID, caseID, a, b := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &fairPlayHTTPUC{}
	router := journalRouter(u, actor)
	base := "/api/events/" + eventID.String() + "/manage/fairplay"

	w := journalCall(router, http.MethodGet, base+"/cases?status=open&rule=rare_wrong&teamId="+a.String()+"&pageSize=20", "", nil)
	if w.Code != http.StatusOK || u.filter.Status != "open" || u.filter.Rule != "rare_wrong" || u.filter.TeamID != a || u.limit != 20 {
		t.Fatalf("list: %d %s %+v", w.Code, w.Body.String(), u.filter)
	}
	for _, bad := range []string{"?status=maybe", "?rule=speed", "?teamId=x", "?pageSize=0", "?pageSize=999"} {
		if w = journalCall(router, http.MethodGet, base+"/cases"+bad, "", nil); w.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d, want 400", bad, w.Code)
		}
	}

	w = journalCall(router, http.MethodGet, base+"/cases/"+caseID.String(), "", nil)
	var detail struct {
		Data struct {
			ID    uuid.UUID
			Facts []struct {
				Kind    string
				Payload map[string]any
			}
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &detail); err != nil || w.Code != http.StatusOK || detail.Data.ID != caseID || len(detail.Data.Facts) != 1 || detail.Data.Facts[0].Payload["value"] != "x" {
		t.Fatalf("case: %d %s", w.Code, w.Body.String())
	}
	if w = journalCall(router, http.MethodGet, base+"/cases/not-an-id", "", nil); w.Code != http.StatusBadRequest {
		t.Fatalf("a bad case id: %d", w.Code)
	}

	body := `{"Outcome":2,"Reason":"handed over","TeamID":"` + a.String() + `","ChallengeID":"` + b.String() + `"}`
	w = journalCall(router, http.MethodPost, base+"/cases/"+caseID.String()+"/decision", body, nil)
	if w.Code != http.StatusOK || u.decided.Outcome != fairPlayCaseModel.OutcomeAnswerAnnulled || u.decided.Reason != "handed over" || u.decided.TeamID != a || u.decided.ChallengeID != b || u.decider != actor {
		t.Fatalf("decision: %d %s %+v by %v", w.Code, w.Body.String(), u.decided, u.decider)
	}
	if w = journalCall(router, http.MethodPost, base+"/cases/"+caseID.String()+"/decision", "{", nil); w.Code != http.StatusBadRequest {
		t.Fatalf("a bad body: %d", w.Code)
	}

	w = journalCall(router, http.MethodPost, base+"/cases/"+caseID.String()+"/revision", `{"Outcome":0,"Reason":"it was theirs"}`, nil)
	if w.Code != http.StatusOK || u.revised.Reason != "it was theirs" || u.revised.Outcome != fairPlayCaseModel.OutcomeNothing || u.decided.Reason != "handed over" {
		t.Fatalf("revision: %d %s %+v", w.Code, w.Body.String(), u.revised)
	}

	w = journalCall(router, http.MethodGet, base+"/timeline?teamA="+a.String()+"&teamB="+b.String(), "", nil)
	if w.Code != http.StatusOK || u.timeline != [2]uuid.UUID{a, b} {
		t.Fatalf("timeline: %d %s", w.Code, w.Body.String())
	}
	for _, bad := range []string{"", "?teamA=" + a.String(), "?teamA=" + a.String() + "&teamB=" + a.String()} {
		if w = journalCall(router, http.MethodGet, base+"/timeline"+bad, "", nil); w.Code != http.StatusBadRequest {
			t.Fatalf("timeline%s: %d, want 400", bad, w.Code)
		}
	}
}
