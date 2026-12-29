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

type answersEditUC struct {
	*accessContractUC
	unseen *[]map[string]bool
	staff  *int
}

func (answersEditUC) SensitiveRegistrationKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return map[string]bool{"passport": true}, nil
}

func (u answersEditUC) UpdateParticipantAnswers(_ context.Context, _, _, _ uuid.UUID, in eventUseCase.ParticipantAnswersEdit) (map[string]any, error) {
	*u.unseen = append(*u.unseen, in.Unseen)
	return map[string]any{"city": "Lviv", "passport": "AB1"}, nil
}

func (u answersEditUC) UpdateParticipantStaffFields(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, map[string]any) (eventUseCase.StaffFieldsView, error) {
	*u.staff++
	return eventUseCase.StaffFieldsView{}, nil
}

// Who does not see a sensitive answer can neither change it nor read it back from a change of another one.
func TestAnswerEditsKeepSensitiveQuestionsFromThoseWhoDoNotSeeThem(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + id.String() + "/manage/participants/" + id.String() + "/"
	for _, tc := range []struct {
		name      string
		manageErr error
		sees      bool
	}{{name: "with the personal-data key", sees: true}, {name: "without it", manageErr: eventManagerModel.ErrEventManagementForbidden.Err()}} {
		t.Run(tc.name, func(t *testing.T) {
			u := answersEditUC{accessContractUC: &accessContractUC{manageErr: tc.manageErr}, unseen: &[]map[string]bool{}, staff: new(int)}
			send := func(path, body string) *httptest.ResponseRecorder {
				req := httptest.NewRequest(http.MethodPut, base+path, strings.NewReader(body))
				req.Header.Set("Content-Type", "application/json")
				rec := httptest.NewRecorder()
				routerAs(u, u.accessContractUC, actor).ServeHTTP(rec, req)
				return rec
			}
			rec := send("answers", `{"Answers":{"city":"Lviv"},"Previous":{"city":"Kyiv"}}`)
			if rec.Code != http.StatusOK || len(*u.unseen) != 1 || (*u.unseen)[0]["passport"] == tc.sees || strings.Contains(rec.Body.String(), "AB1") != tc.sees {
				t.Fatalf("answers: status=%d unseen=%v body=%s", rec.Code, *u.unseen, rec.Body.String())
			}
			rec = send("staff-fields", `{"Values":{"passport":"CD2"}}`)
			if (rec.Code == http.StatusOK) != tc.sees || (*u.staff == 1) != tc.sees {
				t.Fatalf("staff fields: status=%d saved=%d body=%s", rec.Code, *u.staff, rec.Body.String())
			}
		})
	}
}
