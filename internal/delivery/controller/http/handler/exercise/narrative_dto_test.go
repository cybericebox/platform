package exercise

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

func TestCheckDTOCarriesAReviewedCheckBothWays(t *testing.T) {
	check := exerciseModel.Check{Reviewed: &exerciseModel.ReviewedCheck{AcceptAutomatically: true, InputHint: "the hash"}}
	dto := checkToDTO(check)
	if dto.Reviewed == nil || dto.Answer != nil || dto.State != nil {
		t.Fatalf("checkToDTO = %+v, want only the reviewed part", dto)
	}
	raw, err := json.Marshal(dto)
	if err != nil {
		t.Fatal(err)
	}
	var back checkDTO
	if err = json.Unmarshal(raw, &back); err != nil {
		t.Fatal(err)
	}
	got := back.toDomain()
	if got.Reviewed == nil || *got.Reviewed != *check.Reviewed || got.Kind() != "reviewed" {
		t.Fatalf("round trip = %+v, want %+v", got, check)
	}
}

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
	body := `{"Revision":"","Variants":[],"Narrative":{"CoverFileID":"` + cover.String() + `","Story":{"root":{}},"Solution":null}}`
	if err := json.Unmarshal([]byte(body), &current); err != nil {
		t.Fatal(err)
	}
	n := current.Narrative.toDomain()
	if n.CoverFileID == nil || *n.CoverFileID != cover || string(n.Story) != `{"root":{}}` || string(n.Solution) != "null" {
		t.Fatalf("narrative = %+v", n)
	}
	if got := n.Normalize(); len(got.Solution) != 0 {
		t.Fatalf("a null solution is none after Normalize, got %s", got.Solution)
	}
}
