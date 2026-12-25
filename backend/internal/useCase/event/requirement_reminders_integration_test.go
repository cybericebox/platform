package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
)

func (f *flagAttemptFixture) notices(t *testing.T, signalType string) int {
	t.Helper()
	var n int
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT count(*) FROM signal_outbox WHERE signal_type = $1`, signalType).Scan(&n))
	return n
}

// remindingForm gives the captain a form with a deadline at the given moment; remind says whether the reminders are asked for.
func (f *flagAttemptFixture) remindingForm(t *testing.T, remind bool, review eventFormModel.Review, deadline time.Time) (formID, versionID, assignmentID uuid.UUID) {
	t.Helper()
	formID, versionID = f.formWith(t, func(a *eventFormModel.Assignment) {
		a.Review = review
		a.Remind = remind
		a.Gates = nil
		d := time.Now().Add(48 * time.Hour).UTC()
		a.Deadline = &d
	}, nil)
	f.setDeadline(t, deadline)
	return formID, versionID, f.assignmentOf(t, formID)
}

func (f *flagAttemptFixture) pass(t *testing.T) {
	t.Helper()
	require.NoError(t, f.uc.RunEventMailNotices(context.Background()))
}

// One reminder before the deadline, once per delivery.
func TestRequirementReminders_NearDeadlineOnce(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.remindingForm(t, true, "", time.Now().Add(12*time.Hour).UTC())
	f.pass(t)
	require.Equal(t, 1, f.notices(t, "participant.requirement.deadline_near"))
	f.pass(t)
	require.Equal(t, 1, f.notices(t, "participant.requirement.deadline_near"), "once")
	require.Zero(t, f.notices(t, "participant.requirement.overdue"))
}

// A deadline far away is not reminded of yet; one that has passed gets the one note of overdue.
func TestRequirementReminders_FarAheadNothingPassedOverdueOnce(t *testing.T) {
	f := newFlagAttemptFixture(t)
	_, _, assignment := f.remindingForm(t, true, "", time.Now().Add(72*time.Hour).UTC())
	f.pass(t)
	require.Zero(t, f.notices(t, "participant.requirement.deadline_near"))
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE event_form_assignments SET deadline_at = now() - interval '1 hour' WHERE id = $1`, assignment)
	require.NoError(t, err)
	f.pass(t)
	f.pass(t)
	require.Equal(t, 1, f.notices(t, "participant.requirement.overdue"))
	require.Zero(t, f.notices(t, "participant.requirement.deadline_near"))
}

// Off unless the organiser asked.
func TestRequirementReminders_OffByDefault(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.remindingForm(t, false, "", time.Now().Add(12*time.Hour).UTC())
	f.pass(t)
	require.Zero(t, f.notices(t, "participant.requirement.deadline_near"))
}

// Never to a person whose answer waits for a check, by itself or by hand.
func TestRequirementReminders_NeverWhileTheAnswerWaitsForACheck(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID, assignment := f.remindingForm(t, true, eventFormModel.ReviewOrganiser, time.Now().Add(12*time.Hour).UTC())
	require.NoError(t, f.answer(formID, versionID))
	f.pass(t)
	require.Zero(t, f.notices(t, "participant.requirement.deadline_near"))
	reminded, err := f.uc.RemindEventFormAssignment(ctx, f.eventID, formID, assignment, f.ownerID)
	require.NoError(t, err)
	require.Zero(t, reminded)

	// returned: the person has to answer again, so the reminder goes
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, "return", "again", f.ownerID)
	require.NoError(t, err)
	f.pass(t)
	require.Equal(t, 1, f.notices(t, "participant.requirement.deadline_near"))
}

// By hand: those who have not answered, once in a few hours, in the journal.
func TestRequirementReminders_ByHandIsRateLimitedAndJournalled(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, _, assignment := f.remindingForm(t, false, "", time.Now().Add(72*time.Hour).UTC())
	reminded, err := f.uc.RemindEventFormAssignment(ctx, f.eventID, formID, assignment, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, 1, reminded)
	require.Equal(t, 1, f.notices(t, "participant.requirement.deadline_near"), "the deadline is ahead")
	reminded, err = f.uc.RemindEventFormAssignment(ctx, f.eventID, formID, assignment, f.ownerID)
	require.NoError(t, err)
	require.Zero(t, reminded, "not twice within the interval")
	require.Equal(t, []string{"requirements.reminded"}, f.journalOf(t, "requirements."))
}

// The people of a deleted rule are not reminded.
func TestRequirementReminders_NotAfterTheRuleIsDeleted(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, _, assignment := f.remindingForm(t, true, "", time.Now().Add(12*time.Hour).UTC())
	require.NoError(t, f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, assignment, f.ownerID))
	f.pass(t)
	require.Zero(t, f.notices(t, "participant.requirement.deadline_near"))
}

// An event without an end counts as running: its people are reminded.
func TestRequirementReminders_EventWithoutAnEnd(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.remindingForm(t, true, "", time.Now().Add(12*time.Hour).UTC())
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE events SET finish_at = NULL, manual_finished_at = NULL, withdraw_at = NULL WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	f.pass(t)
	require.Equal(t, 1, f.notices(t, "participant.requirement.deadline_near"))
}

// Switching the reminders has its own action in the journal.
func TestRequirementReminders_SwitchIsJournalledByItsOwnAction(t *testing.T) {
	f := newFlagAttemptFixture(t)
	formID, _, assignment := f.remindingForm(t, false, "", time.Now().Add(72*time.Hour).UTC())
	require.NoError(t, f.uc.SetEventFormAssignmentRemind(context.Background(), f.eventID, formID, assignment, true, f.ownerID))
	require.Equal(t, []string{"requirements.remind_switched"}, f.journalOf(t, "requirements."))
}
