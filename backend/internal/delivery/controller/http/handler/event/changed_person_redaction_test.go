package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"

	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type changedPeopleUC struct {
	personalDataUC
}

func changedTeam() eventUseCase.TeamView {
	team := personalDataTeam()
	team.ExtraFields = map[string]any{"city": "Kyiv", "coach_phone": "+380501234567"}
	return team
}

func (changedPeopleUC) SensitiveTeamKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return map[string]bool{"coach_phone": true}, nil
}

func (changedPeopleUC) SensitiveRegistrationKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return map[string]bool{"passport": true}, nil
}

func (changedPeopleUC) CreateManagedTeam(context.Context, uuid.UUID, eventUseCase.CreateManagedTeamInput) (eventUseCase.TeamView, error) {
	return changedTeam(), nil
}

func (changedPeopleUC) UpdateManagedTeam(context.Context, uuid.UUID, uuid.UUID, eventUseCase.UpdateManagedTeamInput) (eventUseCase.TeamView, error) {
	return changedTeam(), nil
}

func (changedPeopleUC) SetTeamAdmission(context.Context, uuid.UUID, uuid.UUID, bool) (eventUseCase.TeamView, error) {
	return changedTeam(), nil
}

func (changedPeopleUC) SetTeamHidden(context.Context, uuid.UUID, uuid.UUID, bool, string) (eventUseCase.TeamView, error) {
	return changedTeam(), nil
}

func (changedPeopleUC) GetTeamProfile(context.Context, uuid.UUID, uuid.UUID) (eventUseCase.TeamProfileView, error) {
	return eventUseCase.TeamProfileView{Team: changedTeam()}, nil
}

func (changedPeopleUC) ResendParticipantInvitation(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (eventUseCase.ParticipantInvitationResult, error) {
	return eventUseCase.ParticipantInvitationResult{Email: participantEmail}, nil
}

func (changedPeopleUC) UpdateParticipantAnswers(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, eventUseCase.ParticipantAnswersEdit) (map[string]any, error) {
	return map[string]any{"city": "Kyiv", "passport": "AB123456"}, nil
}

// The answer to a change shows no more than a read: without the personal-data key no address and no sensitive answer.
func TestAnswersToChangesAreRedactedLikeReads(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + id.String() + "/manage/"
	team := "teams/" + id.String()
	for name, route := range map[string]struct{ method, path, body string }{
		"team read":      {http.MethodGet, team, ""},
		"team create":    {http.MethodPost, "teams", `{"Name":"Alpha","CaptainID":"` + id.String() + `"}`},
		"team update":    {http.MethodPut, team, `{"Name":"Alpha"}`},
		"team admission": {http.MethodPut, team + "/admission", `{"AdmittedManually":true}`},
		"team hidden":    {http.MethodPut, team + "/hidden", `{"Hidden":true}`},
		"resend":         {http.MethodPost, "participants/" + id.String() + "/invitation/resend", ""},
		"answers":        {http.MethodPut, "participants/" + id.String() + "/answers", `{"Answers":{"city":"Kyiv"}}`},
	} {
		for _, sees := range []bool{true, false} {
			u := changedPeopleUC{personalDataUC{accessContractUC: &accessContractUC{}, hideEmails: map[string]bool{}}}
			if !sees {
				u.manageErr = eventManagerModel.ErrEventManagementForbidden.Err()
			}
			req := httptest.NewRequest(route.method, base+route.path, strings.NewReader(route.body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			routerAs(u, u.accessContractUC, actor).ServeHTTP(rec, req)
			body := rec.Body.String()
			if rec.Code != http.StatusOK {
				t.Fatalf("%s: status=%d body=%s", name, rec.Code, body)
			}
			secrets := []string{participantEmail}
			switch {
			case name == "answers":
				secrets = []string{"AB123456"}
			case name != "resend":
				secrets = append(secrets, "+380501234567")
			}
			for _, secret := range secrets {
				if strings.Contains(body, secret) != sees {
					t.Errorf("%s (sees=%v): %q in %s", name, sees, secret, body)
				}
			}
		}
	}
}
