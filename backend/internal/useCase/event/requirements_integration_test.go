package event_test

import (
	"context"
	"errors"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// checkedForm creates a required form with one question that the organizer checks, and delivers it to the captain; it holds
// back the answers of the team until it is accepted.
func (f *flagAttemptFixture) checkedForm(t *testing.T, review eventFormModel.Review) (formID, versionID uuid.UUID) {
	t.Helper()
	return f.formWith(t, func(a *eventFormModel.Assignment) { a.Review = review }, yes())
}

// formWith creates the required form of checkedForm with the rule changed by tune; blocks nil is the default of the event.
func (f *flagAttemptFixture) formWith(t *testing.T, tune func(*eventFormModel.Assignment), blocks *bool) (formID, versionID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, event.CreateEventFormInput{Title: "Proof", Enabled: true, Required: true,
		Document: eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "q", Type: eventContentModel.BlockField, Key: "link", Label: "Link", Input: "text", Required: true}}}})
	require.NoError(t, err)
	rule := eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Gates: []eventFormModel.Capability{eventFormModel.CapabilityChallengeView}}
	tune(&rule)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule, BlocksEnabled: blocks}))
	return form.ID, form.CurrentVersionID
}

func (f *flagAttemptFixture) answer(formID, versionID uuid.UUID) error {
	return f.uc.SubmitEventFormResponse(context.Background(), f.eventID, formID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: versionID, Answers: map[string]any{"link": "https://example.test/proof"}})
}

func (f *flagAttemptFixture) deliveryOf(t *testing.T, formID uuid.UUID) event.EventFormDeliveryView {
	t.Helper()
	list, err := f.uc.ListEventFormDeliveries(context.Background(), f.eventID, formID)
	require.NoError(t, err)
	for _, d := range list {
		if d.UserID == f.captainID {
			return d
		}
	}
	t.Fatal("no delivery for the captain")
	return event.EventFormDeliveryView{}
}

func (f *flagAttemptFixture) blocked(t *testing.T) bool {
	t.Helper()
	_, err := f.submit("ICE{x}")
	return err != nil && participantModelRequired(err)
}

func participantModelRequired(err error) bool {
	return errors.Is(err, participantModel.ErrEventFormRequired.Err())
}

// An answer that waits for a check keeps holding what the form blocks; a return keeps it held with the reason; an accepted
// answer lets go. Every decision is in the journal with who, whom and why.
func TestRequirement_CheckedAnswerHoldsUntilAccepted(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.True(t, f.blocked(t), "delivered: the answers are held back")
	require.Equal(t, eventFormModel.StatePending, f.deliveryOf(t, formID).State)

	_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewAccept, "", f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormReviewTransition.Err(), "nothing to accept yet")

	require.NoError(t, f.answer(formID, versionID))
	require.Equal(t, eventFormModel.StateSubmitted, f.deliveryOf(t, formID).State)
	require.True(t, f.blocked(t), "an answer that waits for a check does not let go")
	require.ErrorIs(t, f.answer(formID, versionID), participantModel.ErrEventFormAnswerLocked.Err(), "no change while it waits")

	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewReturn, "  ", f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormReasonInvalid.Err(), "a return needs a reason")
	returned, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewReturn, "The link is not open", f.ownerID)
	require.NoError(t, err)
	require.Equal(t, eventFormModel.StateReturned, returned.State)
	require.Equal(t, "The link is not open", returned.ReturnReason)
	require.True(t, f.blocked(t))
	pending, err := f.uc.ListPendingEventForms(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, pending, 1)
	require.Equal(t, eventFormModel.StateReturned, pending[0].State, "the person sees why it came back")
	require.Equal(t, "The link is not open", pending[0].ReturnReason)

	require.NoError(t, f.answer(formID, versionID), "answered again")
	accepted, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewAccept, "", f.ownerID)
	require.NoError(t, err)
	require.Equal(t, eventFormModel.StateAccepted, accepted.State)
	require.NotNil(t, accepted.CompletedAt)
	require.False(t, f.blocked(t), "accepted: it lets go")
	require.ErrorIs(t, f.answer(formID, versionID), participantModel.ErrEventFormAnswerLocked.Err(), "a settled answer is not changed behind the check")
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewReturn, "late", f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormReviewTransition.Err())

	entries := map[string]int{}
	for _, item := range f.journalOf(t, "requirements.") {
		entries[item]++
	}
	require.Equal(t, map[string]int{"requirements.returned": 1, "requirements.accepted": 1}, entries)
}

// The organizer lets a person off what is still open, with a reason; nothing else is done in the name of the person.
func TestRequirement_WaiveNeedsAReasonAndLetsGo(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.True(t, f.blocked(t))
	_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewWaive, "", f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormReasonInvalid.Err())
	waived, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewWaive, "A late team", f.ownerID)
	require.NoError(t, err)
	require.Equal(t, eventFormModel.StateWaived, waived.State)
	require.Equal(t, "A late team", waived.WaiveReason)
	require.NotNil(t, waived.WaivedBy)
	require.False(t, f.blocked(t))
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewWaive, "again", f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormReviewTransition.Err())
	require.ErrorIs(t, f.answer(formID, versionID), participantModel.ErrEventFormAnswerLocked.Err())
	require.Equal(t, []string{"requirements.waived"}, f.journalOf(t, "requirements."))
}

// A form that needs no check is accepted at once, as before.
func TestRequirement_NoCheckAcceptsAtOnce(t *testing.T) {
	f := newFlagAttemptFixture(t)
	formID, versionID := f.checkedForm(t, "")
	require.True(t, f.blocked(t))
	require.NoError(t, f.answer(formID, versionID))
	d := f.deliveryOf(t, formID)
	require.Equal(t, eventFormModel.StateAccepted, d.State)
	require.NotNil(t, d.CompletedAt)
	require.False(t, f.blocked(t))
	require.NoError(t, f.answer(formID, versionID), "an answer without a check can still be corrected")
	require.Empty(t, f.journalOf(t, "requirements."))
}

// Migration 0277 on a filled database: down drops the states, up brings them back from completed_at, and nothing that held
// back before holds less.
func TestRequirement_MigrationOnFilledData(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	doneForm, doneVersion := f.checkedForm(t, "")
	require.NoError(t, f.answer(doneForm, doneVersion))
	openForm, _ := f.checkedForm(t, eventFormModel.ReviewOrganiser)

	down, err := os.ReadFile("../../delivery/repository/postgres/migrations/0277_event_requirements.down.sql")
	require.NoError(t, err)
	up, err := os.ReadFile("../../delivery/repository/postgres/migrations/0277_event_requirements.up.sql")
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, string(down))
	require.NoError(t, err)
	var columns int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'event_form_deliveries' AND column_name = 'state'`).Scan(&columns))
	require.Zero(t, columns)
	_, err = f.db.Pool.Exec(ctx, string(up))
	require.NoError(t, err)

	require.Equal(t, eventFormModel.StateAccepted, f.deliveryOf(t, doneForm).State, "what was completed is accepted")
	require.NotNil(t, f.deliveryOf(t, doneForm).SubmittedAt)
	require.Equal(t, eventFormModel.StatePending, f.deliveryOf(t, openForm).State, "what was open stays open")
	require.True(t, f.blocked(t), "the open one still holds")
	require.Nil(t, f.deliveryOf(t, openForm).CompletedAt)
	var review string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT review FROM event_form_assignments LIMIT 1`).Scan(&review))
	require.Equal(t, "auto", review, "the old assignments are not checked")
}

// journalOf lists the actions of a group of the journal, sorted.
func (f *flagAttemptFixture) journalOf(t *testing.T, group string) []string {
	t.Helper()
	out := []string{}
	for _, item := range f.journal(t, event.JournalFilter{Actions: []string{strings.TrimSuffix(group, ".")}}) {
		out = append(out, item.Action)
	}
	sort.Strings(out)
	return out
}

func (f *flagAttemptFixture) setDeadline(t *testing.T, at time.Time) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE event_form_assignments SET deadline_at = $1`, at)
	require.NoError(t, err)
}

func yes() *bool { v := true; return &v }

// A requirement that blocks at its deadline holds nothing before it and everything after; with only a mark it blocks from
// the start and is marked overdue after the deadline.
func TestRequirement_DeadlineBlocksAtItOrOnlyMarks(t *testing.T) {
	f := newFlagAttemptFixture(t)
	soon := time.Now().Add(time.Hour).UTC().Truncate(time.Microsecond)
	formID, _ := f.formWith(t, func(a *eventFormModel.Assignment) {
		a.Deadline = &soon
		a.AfterDeadline = eventFormModel.AfterDeadlineBlock
	}, yes())
	require.False(t, f.blocked(t), "the deadline has not come: nothing is held")
	require.False(t, f.deliveryOf(t, formID).Overdue)
	f.setDeadline(t, time.Now().Add(-time.Minute))
	require.True(t, f.blocked(t), "from the deadline it holds")
	require.True(t, f.deliveryOf(t, formID).Overdue)
	pending, err := f.uc.ListPendingEventForms(context.Background(), f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, pending, 1)
	require.True(t, pending[0].BlocksNow)
	require.True(t, pending[0].Overdue)
	require.NotNil(t, pending[0].DeadlineAt)

	g := newFlagAttemptFixture(t)
	later := time.Now().Add(time.Hour).UTC().Truncate(time.Microsecond)
	markForm, _ := g.formWith(t, func(a *eventFormModel.Assignment) { a.Deadline = &later }, yes())
	require.True(t, g.blocked(t), "a mark does not postpone the gates")
	require.False(t, g.deliveryOf(t, markForm).Overdue)
	g.setDeadline(t, time.Now().Add(-time.Minute))
	require.True(t, g.deliveryOf(t, markForm).Overdue, "after the deadline it is marked")
}

// A requirement made while the event runs does not block until the organizer switches it on with the count he saw.
func TestRequirement_AddedToARunningEventBlocksOnlyWhenSwitchedOn(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, _ := f.formWith(t, func(*eventFormModel.Assignment) {}, nil)
	require.False(t, f.blocked(t), "made in a running event: nothing is held")
	assignments, err := f.uc.ListEventFormAssignments(ctx, f.eventID, formID)
	require.NoError(t, err)
	require.Len(t, assignments, 1)
	require.False(t, assignments[0].BlocksEnabled)
	id := assignments[0].ID

	impact, err := f.uc.GetEventFormAssignmentImpact(ctx, f.eventID, formID, id)
	require.NoError(t, err)
	require.Equal(t, 1, impact.People)
	require.Equal(t, 1, impact.Teams)

	_, err = f.uc.SetEventFormAssignmentBlocks(ctx, f.eventID, formID, id, true, 0, f.ownerID)
	require.ErrorIs(t, err, participantModel.ErrEventFormImpactChanged.Err(), "a count the organizer did not see")
	require.False(t, f.blocked(t), "nothing was switched")

	view, err := f.uc.SetEventFormAssignmentBlocks(ctx, f.eventID, formID, id, true, impact.People, f.ownerID)
	require.NoError(t, err)
	require.True(t, view.BlocksNow)
	require.True(t, f.blocked(t))

	_, err = f.uc.SetEventFormAssignmentBlocks(ctx, f.eventID, formID, id, false, 0, f.ownerID)
	require.NoError(t, err, "switching off needs no count")
	require.False(t, f.blocked(t))
	require.Equal(t, []string{"requirements.blocks_updated", "requirements.blocks_updated"}, f.journalOf(t, "requirements."))

	_, err = f.uc.GetEventFormAssignmentImpact(ctx, f.eventID, formID, uuid.Must(uuid.NewV7()))
	require.Error(t, err)
}
