package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"

	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
)

type testSendContractUC struct {
	templateContractUC
	foreign uuid.UUID
	sent    []string
	values  map[string]string
}

func (u *testSendContractUC) send(channel string, templateID, userID uuid.UUID, values map[string]string) (string, error) {
	if templateID == u.foreign {
		return "", notificationModel.ErrTemplateNotFound.Err()
	}
	u.sent, u.values = append(u.sent, channel+"|"+userID.String()), values
	return "me@example.test", nil
}

func (u *testSendContractUC) SendEventEmailTemplateTest(_ context.Context, _, templateID, userID uuid.UUID, values map[string]string) (string, error) {
	return u.send("email", templateID, userID, values)
}

func (u *testSendContractUC) SendEventInAppTemplateTest(_ context.Context, _, templateID, userID uuid.UUID, values map[string]string) (string, error) {
	return u.send("in-app", templateID, userID, values)
}

func TestEventTemplateTestSend(t *testing.T) {
	actor, eventID, templateID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	setup := func(u *testSendContractUC) func(channel string, id uuid.UUID, body string) int {
		router := testEventCRUDRouter(&eventCRUDContractUC{IUseCase: u}, actor)
		return func(channel string, id uuid.UUID, body string) int {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "/api/events/"+eventID.String()+"/manage/notification-templates/"+channel+"/"+id.String()+"/test", strings.NewReader(body))
			router.ServeHTTP(w, req)
			return w.Code
		}
	}

	u := &testSendContractUC{foreign: uuid.Must(uuid.NewV7())}
	send := setup(u)
	for _, channel := range []string{"email", "in-app"} {
		if code := send(channel, templateID, ""); code != http.StatusOK {
			t.Fatalf("%s without a body: %d", channel, code)
		}
		if code := send(channel, templateID, `{"Variables":{"team_name":"Blue"}}`); code != http.StatusOK || u.values["team_name"] != "Blue" {
			t.Fatalf("%s with variables: %d %v", channel, code, u.values)
		}
		if got := u.sent[len(u.sent)-1]; got != channel+"|"+actor.String() {
			t.Fatalf("sent %q, want to the caller", got)
		}
		if code := send(channel, u.foreign, ""); code != http.StatusNotFound {
			t.Fatalf("%s template of another event: %d", channel, code)
		}
		if code := send(channel, templateID, `{"Variables":{"team_name":"`+strings.Repeat("x", 2001)+`"}}`); code != http.StatusBadRequest {
			t.Fatalf("%s too long: %d", channel, code)
		}
	}

	// Both channels share one limit of a person.
	send = setup(&testSendContractUC{})
	for i := range 10 {
		if code := send([]string{"email", "in-app"}[i%2], templateID, ""); code != http.StatusOK {
			t.Fatalf("send %d: %d", i+1, code)
		}
	}
	if code := send("in-app", templateID, ""); code != http.StatusTooManyRequests {
		t.Fatalf("over the limit: %d", code)
	}
}
