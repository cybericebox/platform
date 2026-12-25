package exercise_test

import (
	"net/http"
	"testing"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Sources are secret-level: they need a password and pass the gate of secret values, with or without them.
func TestExport_SourcesAreGatedLikeSecrets(t *testing.T) {
	body := `{"IDs":["` + uuid.Must(uuid.NewV7()).String() + `"],"IncludeImages":true,"IncludeSources":true`

	uc := &fakeUC{}
	if w := jsonRequest(newEngine(uc, jobCaller), http.MethodPost, "/api/exercises/export", body+`}`); w.Code != http.StatusBadRequest || len(uc.archiveExport.started) != 0 {
		t.Fatalf("without a password: status %d", w.Code)
	}

	uc = &fakeUC{secretsErr: exerciseModel.ErrExerciseForbidden.Err()}
	if w := jsonRequest(newEngine(uc, jobCaller), http.MethodPost, "/api/exercises/export", body+`,"Password":"pw"}`); w.Code != http.StatusForbidden || len(uc.archiveExport.started) != 0 {
		t.Fatalf("without the right: status %d", w.Code)
	}

	uc = &fakeUC{archiveExport: archiveExportCalls{jobID: jobID}}
	w := jsonRequest(newEngine(uc, jobCaller), http.MethodPost, "/api/exercises/export", body+`,"Password":"pw"}`)
	got := uc.archiveExport.started
	if w.Code != http.StatusAccepted || len(got) != 1 || !got[0].IncludeSources || got[0].IncludeSecrets || got[0].Password != "pw" {
		t.Fatalf("status %d passed %+v", w.Code, got)
	}
}
