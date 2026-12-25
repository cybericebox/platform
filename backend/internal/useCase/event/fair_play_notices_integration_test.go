package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	mailModel "github.com/cybericebox/platform/backend/internal/model/mail"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The bell of a jury message cannot be switched off, and the letter can.
func TestFairPlayBellCannotBeSwitchedOff(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	in := event.UpsertNotificationSubscriptionInput{SignalType: "participant.fair_play.decision", Channel: "in_app", Audience: []byte(`{"kind":"signal_subject"}`)}
	_, err := f.uc.UpsertNotificationSubscription(ctx, f.eventID, in)
	require.ErrorIs(t, err, mailModel.ErrRequiredNotification.Err())
	in.Channel = "email"
	_, err = f.uc.UpsertNotificationSubscription(ctx, f.eventID, in)
	require.NoError(t, err)
}

// The jury reads that the team was told only when a message was queued for somebody.
func TestFairPlayTeamIsToldOnlyWhenSomebodyIs(t *testing.T) {
	for name, members := range map[string]bool{"a team with members": true, "a team with nobody left": false} {
		t.Run(name, func(t *testing.T) {
			f := newFairPlayFixture(t)
			ctx := context.Background()
			c := f.openCase(t, "ICE{blue-own-flag-0042}")
			if !members {
				_, err := f.db.Pool.Exec(ctx, "DELETE FROM event_participants WHERE event_id = $1", f.eventID)
				require.NoError(t, err)
			}
			done, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules"}, f.ownerID)
			require.NoError(t, err)
			var queued int
			require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT count(*) FROM signal_outbox WHERE signal_type = 'participant.fair_play.decision'").Scan(&queued))
			require.Equal(t, members, queued > 0)
			require.Equal(t, members, done.TeamNotifiedAt != nil)
		})
	}
}
