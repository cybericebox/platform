package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type openedResultsUC struct {
	*accessContractUC
	at time.Time
}

func (u openedResultsUC) SetResultsOpened(context.Context, uuid.UUID, bool, uuid.UUID) (eventUseCase.ResultsSettingsView, error) {
	return eventUseCase.ResultsSettingsView{UpdatedAt: u.at}, nil
}

// The client sends the version with its next write, so this write answers the new one like the other settings.
func TestResultsOpenedAnswersTheNewVersion(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	at := time.Date(2026, 1, 2, 3, 4, 5, 6000, time.UTC)
	router := routerAs(openedResultsUC{accessContractUC: &accessContractUC{}, at: at}, actor, rbac.RoleUser)
	request := httptest.NewRequest(http.MethodPut, "/api/events/"+eventID.String()+"/manage/results/opened", strings.NewReader(`{"Opened":true}`))
	request.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, request)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Equal(t, eventModel.Version(at), w.Header().Get("ETag"))
}
