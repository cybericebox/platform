package event

import (
	"encoding/json"
	"testing"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The text a team sent is never on the page of a case, whoever reads it.
func TestFairPlayCaseNeverTellsTheSentText(t *testing.T) {
	view := eventUseCase.FairPlayCaseDetailView{Facts: []eventUseCase.FairPlayCaseFactView{
		{Kind: "rare_wrong_shared", Payload: json.RawMessage(`{"value": "ice{decoy-one}", "first_team_id": "a", "second_team_id": "b"}`)},
		{Kind: "foreign_flag_sent", Payload: json.RawMessage(`{"attempt_id": "x", "owner_challenge_id": "y"}`)},
	}}
	for _, answers := range []bool{false, true} {
		out, err := toFairPlayDetailResponse(view, answers)
		if err != nil {
			t.Fatal(err)
		}
		if _, found := out.Facts[0].Payload["value"]; found {
			t.Fatalf("the sent text is on the page: %v", out.Facts[0].Payload)
		}
		if out.Facts[0].Payload["first_team_id"] != "a" || out.Facts[1].Payload["attempt_id"] != "x" {
			t.Fatalf("the rest of the facts is cut too: %v %v", out.Facts[0].Payload, out.Facts[1].Payload)
		}
	}
}

// Who sent the flag is shown only to readers of the attempts; who wrote a case down by hand is shown to every reader of it.
func TestFairPlayCaseNamesTheSenderOnlyToWhoReadsAnswers(t *testing.T) {
	view := eventUseCase.FairPlayCaseDetailView{Facts: []eventUseCase.FairPlayCaseFactView{
		{Kind: "foreign_flag_sent", Person: "Sender"}, {Kind: "report_filed", Person: "Author"},
	}}
	without, err := toFairPlayDetailResponse(view, false)
	if err != nil {
		t.Fatal(err)
	}
	if without.Facts[0].Person != "" || without.Facts[1].Person != "Author" {
		t.Fatalf("people = %q, %q", without.Facts[0].Person, without.Facts[1].Person)
	}
	with, err := toFairPlayDetailResponse(view, true)
	if err != nil {
		t.Fatal(err)
	}
	if with.Facts[0].Person != "Sender" {
		t.Fatalf("a reader of attempts does not get the sender: %q", with.Facts[0].Person)
	}
}
