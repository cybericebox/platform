package event

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type sensitiveKeysUC struct {
	IUseCase
	registration, team map[string]bool
}

func (u sensitiveKeysUC) SensitiveRegistrationKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return u.registration, nil
}
func (u sensitiveKeysUC) SensitiveTeamKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return u.team, nil
}

func testContext() *gin.Context {
	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
	ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)
	return ctx
}

// Staff without the personal-data key never see the answers to sensitive questions; the others are not touched.
func TestRedactSensitiveHidesTheAnswersFromWhoDoesNotHoldTheKey(t *testing.T) {
	h := &Handler{useCase: sensitiveKeysUC{registration: map[string]bool{"passport": true}, team: map[string]bool{"coach_phone": true}}}
	newParticipants := func() []participantResponse {
		return []participantResponse{{Answers: map[string]any{"city": "Kyiv", "passport": "AB123456"}}}
	}
	newTeams := func() []teamResponse {
		return []teamResponse{{ExtraFields: map[string]any{"school": "No. 5", "coach_phone": "+380"}}}
	}
	id := uuid.Must(uuid.NewV7())

	participants, teams := newParticipants(), newTeams()
	if !h.redactSensitive(testContext(), id, true, participants, teams) {
		t.Fatal("a holder of the key is never refused")
	}
	if participants[0].Answers["passport"] == nil || teams[0].ExtraFields["coach_phone"] == nil {
		t.Fatal("a holder of the key sees everything")
	}

	participants, teams = newParticipants(), newTeams()
	if !h.redactSensitive(testContext(), id, false, participants, teams) {
		t.Fatal("redacting never refuses")
	}
	if _, found := participants[0].Answers["passport"]; found || participants[0].Answers["city"] != "Kyiv" {
		t.Fatalf("participant answers: %v", participants[0].Answers)
	}
	if _, found := teams[0].ExtraFields["coach_phone"]; found || teams[0].ExtraFields["school"] != "No. 5" {
		t.Fatalf("team fields: %v", teams[0].ExtraFields)
	}
}

func TestSensitiveAnswersCannotBeSearchedWithoutTheKey(t *testing.T) {
	h := &Handler{useCase: sensitiveKeysUC{registration: map[string]bool{"passport": true}, team: map[string]bool{"coach_phone": true}}}
	id := uuid.Must(uuid.NewV7())
	onPassport := []eventUseCase.AnswerFilter{{Key: "passport", Op: eventUseCase.AnswerFilterContains, Value: "AB"}}
	onCity := []eventUseCase.AnswerFilter{{Key: "city", Op: eventUseCase.AnswerFilterContains, Value: "Ky"}}

	ctx := testContext()
	if h.allowAnswerFilters(ctx, id, false, false, onPassport) || ctx.Writer.Status() != http.StatusBadRequest {
		t.Fatal("a search over a sensitive answer is refused")
	}
	if !h.allowAnswerFilters(testContext(), id, false, false, onCity) {
		t.Fatal("a search over an ordinary answer is not")
	}
	if !h.allowAnswerFilters(testContext(), id, true, false, onPassport) {
		t.Fatal("a holder of the key may search")
	}
	if !h.allowAnswerFilters(testContext(), id, false, true, onPassport) {
		t.Fatal("the key of a registration question means nothing among the team fields")
	}
}
