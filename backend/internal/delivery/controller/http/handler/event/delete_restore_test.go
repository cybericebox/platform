package event_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestDeleteEventWithoutBodyReachesTheUseCaseWithAnEmptyName(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &eventCRUDContractUC{view: eventUseCase.EventView{ID: id, Tag: "t", Name: "N"}, deleteErr: eventModel.ErrEventDeleteNameMismatch.Err()}
	router := testEventCRUDRouter(u, actor)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/events/"+id.String(), nil))
	if u.deleteCalls != 1 || u.deleteName != "" {
		t.Fatalf("an empty body must reach the use case as an empty name, calls=%d name=%q", u.deleteCalls, u.deleteName)
	}
	if w.Code != http.StatusBadRequest {
		t.Fatalf("a wrong name must be refused with 400, got %d body=%s", w.Code, w.Body.String())
	}
}

func TestDeleteEventMalformedBodyIsRefusedBeforeTheUseCase(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &eventCRUDContractUC{view: eventUseCase.EventView{ID: id}}
	router := testEventCRUDRouter(u, actor)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodDelete, "/api/events/"+id.String(), strings.NewReader("{"))
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest || u.deleteCalls != 0 {
		t.Fatalf("status=%d calls=%d", w.Code, u.deleteCalls)
	}
}

func TestDeletePublishedEventIsAConflict(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &eventCRUDContractUC{view: eventUseCase.EventView{ID: id}, deleteErr: eventModel.ErrEventDeleteWhilePublished.Err()}
	router := testEventCRUDRouter(u, actor)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodDelete, "/api/events/"+id.String(), strings.NewReader(`{"Name":"N"}`))
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w, req)
	if w.Code != http.StatusConflict {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}
}

func TestRestoreEventAnswersWhatCameBack(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	u := &eventCRUDContractUC{view: eventUseCase.EventView{ID: id, Tag: "t", Name: "N", Status: eventModel.EventArchivedStatus}, timesLost: true}
	router := testEventCRUDRouter(u, actor)
	envelope := eventRequest(t, router, http.MethodPost, "/api/events/"+id.String()+"/unarchive", "")
	if u.restoreCalls != 1 {
		t.Fatalf("restore calls=%d", u.restoreCalls)
	}
	var data struct {
		Event       struct{ Status string }
		TimesLost   bool
		TimesBack   bool `json:"TimesRestored"`
		NotRestored []string
	}
	if err := json.Unmarshal(envelope["Data"], &data); err != nil {
		t.Fatal(err)
	}
	if !data.TimesLost || data.TimesBack || len(data.NotRestored) != 2 || data.Event.Status == "" {
		t.Fatalf("restore answer = %+v", data)
	}
}
