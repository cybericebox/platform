package event_test

import (
	"context"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

func (f *flagAttemptFixture) assignmentOf(t *testing.T, formID uuid.UUID) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT id FROM event_form_assignments WHERE form_id = $1 AND deleted_at IS NULL`, formID).Scan(&id))
	return id
}

func (f *flagAttemptFixture) deliveriesLeft(t *testing.T, formID uuid.UUID) int {
	t.Helper()
	var n int
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT count(*) FROM event_form_deliveries d JOIN event_form_versions v ON v.id = d.form_version_id WHERE v.form_id = $1`, formID).Scan(&n))
	return n
}

// A deleted rule withdraws what nobody answered, so nothing stays blocked by it; the journal says who deleted what.
func TestRequirementDelete_WithdrawsWhatIsUnansweredAndHoldsNobody(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, _ := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.True(t, f.blocked(t))
	assignmentID := f.assignmentOf(t, formID)

	require.NoError(t, f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, assignmentID, f.ownerID))
	require.False(t, f.blocked(t), "nothing holds the person any more")
	require.Zero(t, f.deliveriesLeft(t, formID), "the unanswered delivery is withdrawn")
	rules, err := f.uc.ListEventFormAssignments(ctx, f.eventID, formID)
	require.NoError(t, err)
	require.Empty(t, rules)
	require.Equal(t, []string{"requirements.rule_deleted"}, f.journalOf(t, "requirements."))
	require.ErrorIs(t, f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, assignmentID, f.ownerID), participantModel.ErrEventFormNotFoundForAnswer.Err(), "a rule is deleted once")
}

// An answer that waits for a check stays readable for the organiser when its rule is deleted, and holds nobody.
func TestRequirementDelete_AnsweredStaysReadableAndHoldsNothing(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.NoError(t, f.answer(formID, versionID))
	require.True(t, f.blocked(t), "it waits for a check and holds")

	require.NoError(t, f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, f.assignmentOf(t, formID), f.ownerID))
	require.False(t, f.blocked(t))
	require.Equal(t, 1, f.deliveriesLeft(t, formID))
	answers, err := f.uc.ListEventFormAnswers(ctx, f.eventID, formID)
	require.NoError(t, err)
	require.Len(t, answers, 1, "the answer is still readable")
	list, err := f.uc.ListEventFormDeliveries(ctx, f.eventID, formID)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Equal(t, eventFormModel.StateSubmitted, list[0].State)
	pending, err := f.uc.ListPendingEventForms(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Empty(t, pending, "the person is not asked for it any more")
}

// A person cannot answer a form whose rule is gone, even a returned one.
func TestRequirementDelete_ReturnedAnswerCannotBeAnsweredAgain(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.NoError(t, f.answer(formID, versionID))
	_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, "return", "again", f.ownerID)
	require.NoError(t, err)
	require.NoError(t, f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, f.assignmentOf(t, formID), f.ownerID))
	require.ErrorIs(t, f.answer(formID, versionID), participantModel.ErrEventFormNotFoundForAnswer.Err())
	require.False(t, f.blocked(t))
}

// The deletion and an answer at the same moment: either the answer was taken first (and stays, holding nothing) or it finds
// nothing to answer; the person is never left held by a rule that is gone.
func TestRequirementDelete_RaceWithAnAnswer(t *testing.T) {
	for round := 0; round < 8; round++ {
		f := newFlagAttemptFixture(t)
		ctx := context.Background()
		formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
		assignmentID := f.assignmentOf(t, formID)
		var wg sync.WaitGroup
		var answerErr, deleteErr error
		wg.Add(2)
		go func() { defer wg.Done(); answerErr = f.answer(formID, versionID) }()
		go func() {
			defer wg.Done()
			deleteErr = f.uc.DeleteEventFormAssignment(ctx, f.eventID, formID, assignmentID, f.ownerID)
		}()
		wg.Wait()
		require.NoError(t, deleteErr)
		require.False(t, f.blocked(t), "round %d: the person is not held by a deleted rule", round)
		left := f.deliveriesLeft(t, formID)
		if answerErr == nil {
			require.Equal(t, 1, left, "an answer taken stays")
		} else {
			require.ErrorIs(t, answerErr, participantModel.ErrEventFormNotFoundForAnswer.Err())
			require.Zero(t, left)
		}
	}
}
