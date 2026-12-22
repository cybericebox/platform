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
	filter  eventUseCase.FairPlayCaseFilter
	limit   int
	decided eventUseCase.DecideFairPlayCaseInput
	revised eventUseCase.DecideFairPlayCaseInput

	reportFilter          eventUseCase.FairPlayReportFilter
	answer                string
	answerBy              uuid.UUID
	mayProblem, mayDecide bool
	opened                uuid.UUID
	decider               uuid.UUID
	timeline              [2]uuid.UUID
	juryView              bool
	err                   error
}

func (u *fairPlayHTTPUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }
func (u *fairPlayHTTPUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error   { return nil }

func (u *fairPlayHTTPUC) FairPlayTasks(context.Context, uuid.UUID) ([]eventUseCase.FairPlayTaskView, error) {
	return []eventUseCase.FairPlayTaskView{{ID: uuid.Must(uuid.NewV7()), Name: "Task"}}, nil
}

// No jury in this event: today's gate decides who decides.
func (u *fairPlayHTTPUC) VerdictHolder(context.Context, uuid.UUID) (bool, bool, error) {
	return false, false, nil
}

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

func (u *fairPlayHTTPUC) ListFairPlayReports(_ context.Context, _ uuid.UUID, f eventUseCase.FairPlayReportFilter, _ int) ([]eventUseCase.FairPlayReportView, error) {
	u.reportFilter = f
	return []eventUseCase.FairPlayReportView{{ID: uuid.Must(uuid.NewV7()), Kind: "problem", Status: "open", Context: json.RawMessage(`{"machines":{"actual":"none"}}`)}}, nil
}

func (u *fairPlayHTTPUC) GetFairPlayReport(_ context.Context, _, id uuid.UUID) (eventUseCase.FairPlayReportView, error) {
	return eventUseCase.FairPlayReportView{ID: id, Kind: "appeal"}, nil
}

func (u *fairPlayHTTPUC) AnswerFairPlayReport(_ context.Context, _, id uuid.UUID, answer string, by uuid.UUID, mayProblem, mayDecide bool) (eventUseCase.FairPlayReportView, error) {
	u.answer, u.answerBy, u.mayProblem, u.mayDecide = answer, by, mayProblem, mayDecide
	return eventUseCase.FairPlayReportView{ID: id, Status: "answered", Answer: answer}, nil
}

func (u *fairPlayHTTPUC) OpenFairPlayCaseFromReport(_ context.Context, _, id, by uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	u.opened = id
	return eventUseCase.FairPlayCaseDetailView{FairPlayCaseView: eventUseCase.FairPlayCaseView{ID: uuid.Must(uuid.NewV7()), Rule: "report"}}, nil
}

func (u *fairPlayHTTPUC) FairPlayTimeline(_ context.Context, _, a, b uuid.UUID, juryView bool) ([]eventUseCase.FairPlayTimelineRow, error) {
	u.timeline, u.juryView = [2]uuid.UUID{a, b}, juryView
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

func TestFairPlayReportRoutes(t *testing.T) {
	actor, eventID, reportID, team := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &fairPlayHTTPUC{}
	router := journalRouter(u, actor)
	base := "/api/events/" + eventID.String() + "/manage/fairplay/reports"

	w := journalCall(router, http.MethodGet, base+"?kind=appeal&status=open&teamId="+team.String(), "", nil)
	if w.Code != http.StatusOK || u.reportFilter.Kind != "appeal" || u.reportFilter.Status != "open" || u.reportFilter.TeamID != team {
		t.Fatalf("list: %d %s %+v", w.Code, w.Body.String(), u.reportFilter)
	}
	for _, bad := range []string{"?kind=chat", "?status=maybe", "?teamId=x", "?pageSize=0"} {
		if w = journalCall(router, http.MethodGet, base+bad, "", nil); w.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d, want 400", bad, w.Code)
		}
	}
	if w = journalCall(router, http.MethodGet, base+"/"+reportID.String(), "", nil); w.Code != http.StatusOK {
		t.Fatalf("report: %d %s", w.Code, w.Body.String())
	}
	w = journalCall(router, http.MethodPost, base+"/"+reportID.String()+"/answer", `{"Answer":"fixed"}`, nil)
	if w.Code != http.StatusOK || u.answer != "fixed" || u.answerBy != actor || !u.mayProblem || !u.mayDecide {
		t.Fatalf("answer: %d %s %q by %v problem=%v decide=%v", w.Code, w.Body.String(), u.answer, u.answerBy, u.mayProblem, u.mayDecide)
	}
	if w = journalCall(router, http.MethodPost, base+"/"+reportID.String()+"/answer", `{}`, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("an empty answer: %d", w.Code)
	}
	if w = journalCall(router, http.MethodPost, base+"/"+reportID.String()+"/case", "", nil); w.Code != http.StatusOK || u.opened != reportID {
		t.Fatalf("case: %d %s", w.Code, w.Body.String())
	}
}
