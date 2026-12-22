package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	eventFormModel "github.com/cybericebox/backend/internal/model/eventForm"
	"github.com/cybericebox/backend/internal/useCase/event"
	"github.com/cybericebox/backend/internal/useCase/eventAnalytics"
)

func (f *flagAttemptFixture) pulseWaiting(t *testing.T) eventAnalytics.RunPulseWaitingChecks {
	t.Helper()
	uc := eventAnalytics.New(eventAnalytics.Dependencies{
		Store: eventAnalyticsRepo.New(f.db.Queries), Events: eventRepo.New(f.db.Queries),
		Configs: eventConfigRepo.New(f.db.Queries), Memberships: eventManagerRepo.New(f.db.Queries),
		Now: time.Now,
	})
	view, err := uc.GetRunPulse(context.Background(), f.eventID)
	require.NoError(t, err)
	return view.WaitingChecks
}

func (f *flagAttemptFixture) formWaiting(t *testing.T, formID interface{ String() string }) (int, *time.Time) {
	t.Helper()
	forms, err := f.uc.ListEventForms(context.Background(), f.eventID)
	require.NoError(t, err)
	for _, form := range forms {
		if form.ID.String() == formID.String() {
			return form.WaitingChecks, form.WaitingSince
		}
	}
	t.Fatal("form not listed")
	return 0, nil
}

// The organiser sees that answers wait: per form and in the pulse of the run; it goes with the decision.
func TestRequirementWaiting_PersonRequirementCountedUntilDecided(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	count, since := f.formWaiting(t, formID)
	require.Zero(t, count, "nothing is answered yet")
	require.Nil(t, since)
	require.Zero(t, f.pulseWaiting(t).Count)

	require.NoError(t, f.answer(formID, versionID))
	count, since = f.formWaiting(t, formID)
	require.Equal(t, 1, count)
	require.NotNil(t, since)
	pulse := f.pulseWaiting(t)
	require.Equal(t, 1, pulse.Count)
	require.NotNil(t, pulse.OldestSince)

	_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewAccept, "", f.ownerID)
	require.NoError(t, err)
	count, _ = f.formWaiting(t, formID)
	require.Zero(t, count)
	require.Zero(t, f.pulseWaiting(t).Count)
}

// A team is one answer waiting, however many people it has; a deleted rule waits for nobody.
func TestRequirementWaiting_TeamOnceAndNotAfterDeletion(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.secondMember(t)
	m.move(t, m.newcomer, m.blueID)
	m.teamSettled(t, "")
	count, _ := m.formWaiting(t, m.form.ID)
	require.Equal(t, 1, count, "three members, one answer")
	require.Equal(t, 1, m.pulseWaiting(t).Count)

	require.NoError(t, m.uc.DeleteEventFormAssignment(context.Background(), m.eventID, m.form.ID, m.assignmentOf(t, m.form.ID), m.ownerID))
	count, _ = m.formWaiting(t, m.form.ID)
	require.Zero(t, count)
	require.Zero(t, m.pulseWaiting(t).Count)
}
