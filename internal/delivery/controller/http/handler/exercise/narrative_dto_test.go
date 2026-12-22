package exercise

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
)

func TestSaveDraftRequestKeepsTheNarrativeAbsentWhenNotSent(t *testing.T) {
	var old saveDraftRequest
	if err := json.Unmarshal([]byte(`{"Revision":"","AdminNote":"n","Variants":[]}`), &old); err != nil {
		t.Fatal(err)
	}
	if old.Narrative != nil {
		t.Fatal("a client that does not know the narrative must not send one: absent means keep what is stored")
	}
	cover := uuid.Must(uuid.NewV7())
	var current saveDraftRequest
	body := `{"Revision":"","Variants":[],"Narrative":{"CoverFileID":"` + cover.String() + `","Story":{"root":{}}}}`
	if err := json.Unmarshal([]byte(body), &current); err != nil {
		t.Fatal(err)
	}
	n := current.Narrative.toDomain()
	if n.CoverFileID == nil || *n.CoverFileID != cover || string(n.Story) != `{"root":{}}` {
		t.Fatalf("narrative = %+v", n)
	}
}
