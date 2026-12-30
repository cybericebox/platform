package event_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
)

// A page from before the check had its own address sends DryRun to the adding one: it is refused, never carried out.
func TestAddingRefusesTheOldDryRunFlag(t *testing.T) {
	actor, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	base := "/api/events/" + id.String() + "/manage/"
	entries := `{"Entries":[{"Email":"a@example.test"}],"DryRun":true}`
	for path, body := range map[string]string{
		"participants/invitations":              entries,
		"teams/" + id.String() + "/invitations": entries,
		"teams/batch":                           `{"Teams":[],"DryRun":true}`,
	} {
		uc := &inviteCaptureUC{}
		router := testEventCRUDRouter(&eventCRUDContractUC{IUseCase: uc}, actor)
		req := httptest.NewRequest(http.MethodPost, base+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest || len(uc.noEmail) != 0 {
			t.Errorf("%s: status=%d added=%d body=%s", path, rec.Code, len(uc.noEmail), rec.Body.String())
		}
	}
}
