package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	eventHandler "github.com/cybericebox/backend/internal/delivery/controller/http/handler/event"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type readinessHTTPUC struct {
	eventHandler.IUseCase
	mayReadTasks bool
}

func (u *readinessHTTPUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }
func (u *readinessHTTPUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error   { return nil }
func (u *readinessHTTPUC) RequireManageEventFor(_ context.Context, _, _ uuid.UUID, key authz.Key) error {
	if key == authz.EventTasksRead && !u.mayReadTasks {
		return eventManagerModel.ErrEventManagementForbidden.Err()
	}
	return nil
}
func (u *readinessHTTPUC) GetEventReadiness(context.Context, uuid.UUID) (eventUseCase.ReadinessView, error) {
	return eventUseCase.ReadinessView{ShortFlags: []eventUseCase.ReadinessShortFlagView{{EventExerciseID: uuid.Must(uuid.NewV7()), Name: "Web warm-up", Bits: 12}}}, nil
}

// The sets with a short flag template are a fact about the tasks: the readiness gives them only to who may read tasks.
func TestReadinessShortFlagsNeedTheRightToReadTasks(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, may := range []bool{true, false} {
		router := journalRouter(&readinessHTTPUC{mayReadTasks: may}, actor)
		w := journalCall(router, http.MethodGet, "/api/events/"+eventID.String()+"/manage/readiness", "", nil)
		var body struct {
			Data struct{ ShortFlags []struct{ Name string } }
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || w.Code != http.StatusOK {
			t.Fatalf("readiness: %d %s", w.Code, w.Body.String())
		}
		if got := len(body.Data.ShortFlags); (got == 1) != may || (!may && got != 0) {
			t.Fatalf("may read tasks %v: %d short flag sets in %s", may, got, w.Body.String())
		}
	}
}
