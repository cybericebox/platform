package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *flagAttemptFixture) validRule() eventFormModel.Assignment {
	return eventFormModel.Assignment{Trigger: eventFormModel.TriggerManual, Presentation: eventFormModel.PresentationTask,
		Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}}}
}

// Every refusal of a rule is a client error that names the field and the reason, never a failure of the platform.
func TestRuleRefusals_AreClientErrorsWithTheirOwnReason(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	soon := time.Now().Add(time.Hour).UTC()
	zero := int32(0)
	cases := []struct {
		name, field, reason string
		tune                func(*eventFormModel.Assignment)
	}{
		{"block without a deadline", "Deadline", "deadline_required_to_block", func(a *eventFormModel.Assignment) { a.AfterDeadline = eventFormModel.AfterDeadlineBlock }},
		{"reminders without a deadline", "Deadline", "deadline_required_to_remind", func(a *eventFormModel.Assignment) { a.Remind = true }},
		{"unknown trigger", "Trigger", "trigger_unsupported", func(a *eventFormModel.Assignment) { a.Trigger = "sometime" }},
		{"timed without a time", "At", "time_required", func(a *eventFormModel.Assignment) { a.Trigger = eventFormModel.TriggerAtTime }},
		{"a time on a rule that is not timed", "At", "time_only_for_timed", func(a *eventFormModel.Assignment) { a.At = &soon }},
		{"unknown audience", "Audience", "audience_unsupported", func(a *eventFormModel.Assignment) { a.Audience = eventFormModel.Audience{Kind: "everybody"} }},
		{"selected users without users", "Audience", "audience_users_required", func(a *eventFormModel.Assignment) {
			a.Audience = eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers}
		}},
		{"selected teams without teams", "Audience", "audience_teams_required", func(a *eventFormModel.Assignment) {
			a.Audience = eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedTeams}
		}},
		{"small teams without a size", "Audience", "audience_threshold_required", func(a *eventFormModel.Assignment) {
			a.Audience = eventFormModel.Audience{Kind: eventFormModel.AudienceTeamsBelowSize, BelowSize: &zero}
		}},
		{"by an answer without a condition", "Audience", "audience_condition_required", func(a *eventFormModel.Assignment) {
			a.Audience = eventFormModel.Audience{Kind: eventFormModel.AudienceByAnswer}
		}},
		{"by an answer with a wrong condition", "Audience", "audience_condition_invalid", func(a *eventFormModel.Assignment) {
			a.Audience = eventFormModel.Audience{Kind: eventFormModel.AudienceByAnswer, Answer: &eventFormModel.AnswerCondition{Key: "city", Op: "sounds_like"}}
		}},
		{"unknown presentation", "Presentation", "presentation_unsupported", func(a *eventFormModel.Assignment) { a.Presentation = "popup" }},
		{"unknown subject", "Subject", "subject_unsupported", func(a *eventFormModel.Assignment) { a.Subject = "family" }},
		{"unknown after-deadline", "AfterDeadline", "after_deadline_unsupported", func(a *eventFormModel.Assignment) { a.AfterDeadline = "explode" }},
		{"unknown review", "Review", "review_unsupported", func(a *eventFormModel.Assignment) { a.Review = "psychic" }},
		{"unknown gate", "Gates", "gate_unsupported", func(a *eventFormModel.Assignment) { a.Gates = []eventFormModel.Capability{"fly"} }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rule := f.validRule()
			c.tune(&rule)
			err := f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule})
			require.Error(t, err)
			var coded interface{ PublicContext() map[string]any }
			require.True(t, errors.As(err, &coded), "an error with a public context: %v", err)
			require.Equal(t, c.field, coded.PublicContext()[participantModel.DetailField])
			require.Equal(t, c.reason, coded.PublicContext()[participantModel.ContextRuleReason])
			require.ErrorIs(t, err, participantModel.ErrEventFormRuleInvalid.WithMessage("").Err(), "a client error of its own")
		})
	}
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: f.validRule()}), "a good rule is taken")
}

func (f *flagAttemptFixture) ruleAfter(t *testing.T, trigger eventFormModel.Trigger, forExisting *bool) (formID, assignmentID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	rule := eventFormModel.Assignment{Trigger: trigger, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSignalSubject},
		Presentation: eventFormModel.PresentationTask, Gates: []eventFormModel.Capability{eventFormModel.CapabilityChallengeSubmit}}
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: rule, ForExisting: forExisting}))
	return form.ID, f.assignmentOf(t, form.ID)
}

func (f *flagAttemptFixture) impactOf(t *testing.T, formID, assignmentID uuid.UUID) int {
	t.Helper()
	impact, err := f.uc.GetEventFormAssignmentImpact(context.Background(), f.eventID, formID, assignmentID)
	require.NoError(t, err)
	return impact.People
}

// A rule after the approval, made when people have been approved already, reaches them at once, and its impact says so.
func TestRuleAfterTheMoment_ReachesThoseWhoPassedAlready(t *testing.T) {
	f := newFlagAttemptFixture(t) // the captain of Blue is an approved participant
	for _, trigger := range []eventFormModel.Trigger{eventFormModel.TriggerAfterApproval, eventFormModel.TriggerRegistrationOpenCompleted, eventFormModel.TriggerRegistrationApprovalSubmitted} {
		formID, assignmentID := f.ruleAfter(t, trigger, nil)
		require.Equal(t, 1, f.impactOf(t, formID, assignmentID), string(trigger))
		d, has := f.deliveryFor(t, formID, f.captainID)
		require.True(t, has, string(trigger))
		require.Equal(t, eventFormModel.StatePending, d.State)
		require.True(t, f.blocked(t), "it holds, as it says")
	}
}

// The wish to reach only those who come later leaves the present people alone.
func TestRuleAfterTheMoment_OnlyThoseWhoComeLater(t *testing.T) {
	f := newFlagAttemptFixture(t)
	no := false
	formID, assignmentID := f.ruleAfter(t, eventFormModel.TriggerAfterApproval, &no)
	require.Zero(t, f.impactOf(t, formID, assignmentID))
	_, has := f.deliveryFor(t, formID, f.captainID)
	require.False(t, has)
	require.False(t, f.blocked(t))
}

// An applicant who is still waiting has passed the moment of the application, not that of the approval.
func TestRuleAfterTheMoment_AnApplicantWhoWaits(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	var applicant uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.redID).Scan(&applicant))
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`, f.eventID, applicant, int16(participantModel.StatusPending))
	require.NoError(t, err)
	applied, _ := f.ruleAfter(t, eventFormModel.TriggerRegistrationApprovalSubmitted, nil)
	approved, _ := f.ruleAfter(t, eventFormModel.TriggerAfterApproval, nil)
	_, hasApplied := f.deliveryFor(t, applied, applicant)
	_, hasApproved := f.deliveryFor(t, approved, applicant)
	require.True(t, hasApplied, "applied")
	require.False(t, hasApproved, "not approved yet")
}
