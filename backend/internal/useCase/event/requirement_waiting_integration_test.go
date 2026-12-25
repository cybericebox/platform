package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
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

// The pulse names the forms the answers wait in: the one that has waited longest first when the numbers are equal.
func TestRequirementWaiting_PulseListsTheFormsOldestFirst(t *testing.T) {
	f := newFlagAttemptFixture(t)
	first, firstVersion := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	second, secondVersion := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.NoError(t, f.answer(second, secondVersion))
	time.Sleep(20 * time.Millisecond)
	require.NoError(t, f.answer(first, firstVersion))

	pulse := f.pulseWaiting(t)
	require.Equal(t, 2, pulse.Count)
	require.Len(t, pulse.Forms, 2)
	require.Equal(t, second, pulse.Forms[0].FormID, "the answer that waits longest comes first")
	require.Equal(t, first, pulse.Forms[1].FormID)
	require.Equal(t, "Proof", pulse.Forms[0].Title)
	require.Equal(t, 1, pulse.Forms[0].Count)
	require.True(t, pulse.Forms[0].Since.Before(pulse.Forms[1].Since))
	require.Equal(t, pulse.Forms[0].Since, *pulse.OldestSince)
}
