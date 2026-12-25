package event

import (
	"encoding/json"
	"testing"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The text of a wrong answer a team sent is in the facts of a case, and it is shown only to who may read answers.
func TestFairPlayCaseTellsTheWrongAnswerOnlyToWhoReadsAnswers(t *testing.T) {
	view := eventUseCase.FairPlayCaseDetailView{Facts: []eventUseCase.FairPlayCaseFactView{
		{Kind: "rare_wrong_shared", Payload: json.RawMessage(`{"value": "ice{decoy-one}", "first_team_id": "a", "second_team_id": "b"}`)},
		{Kind: "foreign_flag_sent", Payload: json.RawMessage(`{"attempt_id": "x", "owner_challenge_id": "y"}`)},
	}}
	without, err := toFairPlayDetailResponse(view, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, found := without.Facts[0].Payload["value"]; found {
		t.Fatalf("the answer text reaches a reader without the right to read answers: %v", without.Facts[0].Payload)
	}
	if without.Facts[0].Payload["first_team_id"] != "a" || without.Facts[1].Payload["attempt_id"] != "x" {
		t.Fatalf("the rest of the facts is cut too: %v %v", without.Facts[0].Payload, without.Facts[1].Payload)
	}
	with, err := toFairPlayDetailResponse(view, true)
	if err != nil {
		t.Fatal(err)
	}
	if with.Facts[0].Payload["value"] != "ice{decoy-one}" {
		t.Fatalf("a reader of answers does not get the text: %v", with.Facts[0].Payload)
	}
}
