package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Can a person be held for ever by a requirement? Each test is one way it could happen.

func (f *flagAttemptFixture) updateProof(t *testing.T, formID uuid.UUID, enabled bool, keys ...string) event.EventFormView {
	t.Helper()
	blocks := make([]eventContentModel.Block, 0, len(keys))
	for _, key := range keys {
		blocks = append(blocks, eventContentModel.Block{ID: key, Type: eventContentModel.BlockField, Key: key, Label: key, Input: "text", Required: true})
	}
	view, err := f.uc.UpdateEventForm(context.Background(), f.eventID, formID, event.CreateEventFormInput{Title: "Proof", Enabled: enabled, Required: true, Document: eventContentModel.Document{Blocks: blocks}})
	require.NoError(t, err)
	return view
}

// A form that is switched off holds nobody; switched on again it holds again.
func TestRequirementStuck_FormSwitchedOff(t *testing.T) {
	f := newFlagAttemptFixture(t)
	formID, _ := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.True(t, f.blocked(t))
	f.updateProof(t, formID, false, "link")
	require.False(t, f.blocked(t))
}

// A question taken out of the form after it was delivered: the person still answers the version they were given and is let go.
func TestRequirementStuck_QuestionDeletedAfterDelivery(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, "")
	f.updateProof(t, formID, true, "other")
	require.True(t, f.blocked(t))
	pending, err := f.uc.ListPendingEventForms(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, pending, 1)
	require.NoError(t, f.uc.SubmitEventFormResponse(ctx, f.eventID, formID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: pending[0].FormVersionID, Answers: map[string]any{"link": "https://example.test/a"}}))
	require.False(t, f.blocked(t))
	_ = versionID
}

// A second rule gives the same person the newer version of the form while the first rule's delivery of the older version
// still waits: answering the newer one must not leave the older one holding for ever.
func TestRequirementStuck_OlderVersionOfTheSameForm(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, _ := f.checkedForm(t, "")
	newer := f.updateProof(t, formID, true, "link")
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, formID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Gates: []eventFormModel.Capability{eventFormModel.CapabilityChallengeSubmit}}}))
	require.True(t, f.blocked(t))
	require.NoError(t, f.answer(formID, newer.CurrentVersionID))
	require.False(t, f.blocked(t), "the answer to the newer version lets go of the older delivery too")
}

// A member who moves to another team keeps a delivery of their own and can answer it, so they are never held for ever.
func TestRequirementStuck_MemberLeftTheTeam(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	member := f.secondMember(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Review: eventFormModel.ReviewOrganiser, Subject: eventFormModel.SubjectTeam}}))
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_participants SET team_id = NULL, team_role = NULL WHERE event_id = $1 AND user_id = $2`, f.eventID, member)
	require.NoError(t, err)
	require.NoError(t, f.answerAs(form, member, "https://example.test/alone"), "a person without a team answers the delivery they have")
	d, _ := f.deliveryFor(t, form.ID, member)
	require.Equal(t, eventFormModel.StateSubmitted, d.State)
}
