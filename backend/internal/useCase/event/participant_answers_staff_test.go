package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An organizer changes a participant's ordinary answers: only what they saw, never a newer answer, never a question they
// do not see or one that is not there.
func TestOrganizerChangesParticipantAnswers(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.sensitiveData(t)
	ctx := context.Background()
	save := func(in event.ParticipantAnswersEdit) (map[string]any, error) {
		return f.uc.UpdateParticipantAnswers(ctx, f.eventID, f.captainID, f.ownerID, in)
	}
	city := func(value, was any) event.ParticipantAnswersEdit {
		return event.ParticipantAnswersEdit{Answers: map[string]any{"city": value}, Previous: map[string]any{"city": was}}
	}

	got, err := save(city("Lviv", "Kyiv"))
	require.NoError(t, err)
	require.Equal(t, "Lviv", got["city"])
	require.Equal(t, "AB123456", got["passport"], "what was not changed stays")

	_, err = save(city("Odesa", "Kyiv"))
	require.ErrorIs(t, err, participantModel.ErrParticipantAnswersChanged.Err(), "somebody changed it since")

	_, err = save(event.ParticipantAnswersEdit{Answers: map[string]any{"passport": "CD1"}, Previous: map[string]any{"passport": "AB123456"}, Unseen: map[string]bool{"passport": true}})
	require.ErrorIs(t, err, participantModel.ErrParticipantFieldNotEditable.Err(), "a question the caller does not see")

	_, err = save(event.ParticipantAnswersEdit{Answers: map[string]any{"unknown": "x"}})
	require.ErrorIs(t, err, participantModel.ErrParticipantFieldNotEditable.Err())

	var stored string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT answers->>'city' FROM event_form_answers WHERE user_id = $1`, f.captainID).Scan(&stored))
	require.Equal(t, "Lviv", stored)
}
