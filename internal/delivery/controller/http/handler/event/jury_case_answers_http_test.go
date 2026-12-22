package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// factsCase is a case whose fact holds the text of a wrong answer.
func factsCase() eventUseCase.FairPlayCaseDetailView {
	return eventUseCase.FairPlayCaseDetailView{FairPlayCaseView: eventUseCase.FairPlayCaseView{ID: uuid.Must(uuid.NewV7()), Rule: "rare_wrong"},
		Facts: []eventUseCase.FairPlayCaseFactView{{Kind: "rare_wrong_shared", At: time.Now(), Payload: json.RawMessage(`{"value":"the wrong text"}`)}}}
}

// Every answer that is the card of a case holds the facts.
type jurorCaseUC struct{ jurorUC }

func (jurorCaseUC) GetFairPlayCase(context.Context, uuid.UUID, uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	return factsCase(), nil
}
func (jurorCaseUC) DecideFairPlayCase(context.Context, uuid.UUID, uuid.UUID, eventUseCase.DecideFairPlayCaseInput, uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	return factsCase(), nil
}
func (jurorCaseUC) ReviseFairPlayCase(context.Context, uuid.UUID, uuid.UUID, eventUseCase.DecideFairPlayCaseInput, uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	return factsCase(), nil
}
func (jurorCaseUC) OpenFairPlayCaseFromReport(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (eventUseCase.FairPlayCaseDetailView, error) {
	return factsCase(), nil
}

// An organiser reads the card too: today's gate admits them.
type organiserCaseUC struct{ jurorCaseUC }

func (organiserCaseUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }

// The jury holds event.attempts.answers.read, so the card of a case shows it the wrong answers sent; a person with no
// role does not get the card at all.
func TestTheCardOfACaseShowsTheWrongAnswersToTheJury(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + eventID.String() + "/manage/fairplay/"
	id := uuid.Must(uuid.NewV7()).String()
	routes := []struct{ method, path, body string }{
		{http.MethodGet, base + "cases/" + id, ""},
		{http.MethodPost, base + "cases/" + id + "/decision", `{"Outcome":1,"Reason":"r"}`},
		{http.MethodPost, base + "cases/" + id + "/revision", `{"Outcome":1,"Reason":"r"}`},
		{http.MethodPost, base + "reports/" + id + "/case", `{}`},
	}
	juror := jurorUC{fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: true, holds: true}
	for _, route := range routes {
		call := func(router http.Handler) (int, string) {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(route.method, route.path, strings.NewReader(route.body))
			req.Header.Set("Content-Type", "application/json")
			router.ServeHTTP(w, req)
			return w.Code, w.Body.String()
		}
		for name, router := range map[string]http.Handler{
			"a juror":      jurorRouter(jurorCaseUC{juror}, actor),
			"an organiser": jurorRouter(organiserCaseUC{jurorCaseUC{juror}}, actor),
		} {
			code, body := call(router)
			require.Equal(t, http.StatusOK, code, "%s %s: %s", name, route.path, body)
			require.Contains(t, body, "the wrong text", "%s %s", name, route.path)
		}
		code, body := call(jurorRouter(jurorCaseUC{jurorUC{fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: true}}, actor))
		require.Equal(t, http.StatusForbidden, code, "no role: %s", route.path)
		require.NotContains(t, body, "the wrong text")
	}
}
