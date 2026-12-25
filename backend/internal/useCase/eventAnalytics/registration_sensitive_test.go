package eventAnalytics

import (
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// A sensitive question is not summarized in the analytics of the registration answers.
func TestBuildQuestionsSkipsSensitiveQuestions(t *testing.T) {
	version := uuid.Must(uuid.NewV7())
	versions := []eventAnalyticsRepo.FormVersion{{ID: version, Version: 1, Blocks: []eventContentModel.Block{
		{ID: "a", Type: eventContentModel.BlockField, Key: "city", Input: "text", Label: "City"},
		{ID: "b", Type: eventContentModel.BlockField, Key: "diagnosis", Input: "text", Label: "Health", Sensitive: true},
	}}}
	answers := []eventAnalyticsRepo.FormAnswer{{VersionID: version, Answers: map[string]any{"city": "Kyiv", "diagnosis": "x"}}}
	questions := buildQuestions(versions, answers)
	if len(questions) != 1 || questions[0].Key != "city" {
		t.Fatalf("questions = %+v", questions)
	}
}
