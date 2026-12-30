package eventAnalytics_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type archiveStore struct{ eventAnalytics.Store }

func (archiveStore) FileParticipants(context.Context, uuid.UUID) ([]eventAnalyticsRepo.FileParticipant, error) {
	return []eventAnalyticsRepo.FileParticipant{{Name: "Olena", Email: "olena@example.test"}}, nil
}

func (archiveStore) RegistrationFormVersions(context.Context, uuid.UUID) ([]eventAnalyticsRepo.FormVersion, error) {
	field := func(key string, sensitive bool) eventContentModel.Block {
		return eventContentModel.Block{Type: eventContentModel.BlockField, Key: key, Label: key, Sensitive: sensitive}
	}
	// "health" was sensitive once: it stays so although the newest version does not say it.
	return []eventAnalyticsRepo.FormVersion{{Blocks: []eventContentModel.Block{field("health", true)}},
		{Blocks: []eventContentModel.Block{field("school", false), field("health", false)}}}, nil
}

func (archiveStore) FileFormAnswers(context.Context, uuid.UUID) ([]eventAnalyticsRepo.FileFormAnswer, error) {
	return []eventAnalyticsRepo.FileFormAnswer{{Answers: map[string]any{"school": "a", "health": "b"}}}, nil
}

// The sensitive questions of the form and the addresses need the right to personal data.
func TestArchiveKeepsSensitiveAnswersForTheRightToPersonalData(t *testing.T) {
	uc := eventAnalytics.New(eventAnalytics.Dependencies{Store: archiveStore{}})
	for _, personal := range []bool{false, true} {
		out, err := uc.GetEventAnalyticsArchive(context.Background(), uuid.Must(uuid.NewV7()), eventAnalytics.FileRights{People: true, Forms: true, Emails: personal})
		require.NoError(t, err)
		require.Len(t, out.Questions, map[bool]int{false: 1, true: 2}[personal])
		_, told := out.FormAnswers[0].Answers["health"]
		require.Equal(t, personal, told)
		require.Equal(t, personal, out.Participants[0].Email != "")
	}
}

func (archiveStore) FileHints(context.Context, uuid.UUID) ([]eventAnalyticsRepo.FileHint, error) {
	return []eventAnalyticsRepo.FileHint{{Name: "Olena"}}, nil
}

// Answers and the reasons of manual decisions are not even read without the right to read answers: the store here
// has no FileAttempts and would panic.
func TestArchiveDoesNotReadAttemptsWithoutTheRightToAnswers(t *testing.T) {
	uc := eventAnalytics.New(eventAnalytics.Dependencies{Store: archiveStore{}})
	out, err := uc.GetEventAnalyticsArchive(context.Background(), uuid.Must(uuid.NewV7()), eventAnalytics.FileRights{Attempts: true})
	require.NoError(t, err)
	require.Nil(t, out.Attempts)
	require.Len(t, out.Hints, 1)
	require.Empty(t, out.Hints[0].Name)
}
