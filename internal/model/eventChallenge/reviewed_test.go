package eventChallengeModel

import (
	"testing"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

func reviewedTask(accept bool) exerciseModel.Task {
	return exerciseModel.Task{
		ID: uuid.Must(uuid.NewV7()), Name: "report", Difficulty: exerciseModel.DifficultyEasy,
		Check: exerciseModel.Check{Reviewed: &exerciseModel.ReviewedCheck{AcceptAutomatically: accept, InputHint: "the hash of the recording"}},
	}
}

func TestReviewedSnapshotAnswer(t *testing.T) {
	for _, accept := range []bool{false, true} {
		snapshot, err := SnapshotForTask(reviewedTask(accept))
		if err != nil {
			t.Fatal(err)
		}
		answer := AnswerOfSnapshot(snapshot)
		if !answer.Reviewed || answer.AcceptAutomatically != accept || answer.Type != exerciseModel.AnswerTypeText || answer.InputHint != "the hash of the recording" {
			t.Fatalf("accept=%v: snapshot answer = %+v", accept, answer)
		}
		// There is no expected value: whatever is typed, only the automatic acceptance decides.
		if got := answer.Matches("", "anything", "anything"); got != accept {
			t.Fatalf("accept=%v: Matches = %v", accept, got)
		}
	}
}

func TestAnswerSnapshotWithoutReviewKeepsItsBehaviour(t *testing.T) {
	answer := SnapshotAnswer{Type: exerciseModel.AnswerTypeFlag}
	if !answer.Matches("ICE{a}", "ICE{a}", "ICE{a}") || answer.Matches("ICE{a}", "ICE{b}", "ICE{b}") {
		t.Fatal("a flag answer is compared exactly as before")
	}
	if answer.Reviewed {
		t.Fatal("an answer is not reviewed unless the snapshot says so")
	}
}
