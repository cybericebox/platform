package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	eventFormRepo "github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// FormAssignmentView is one delivery rule of a form with what it blocks and whether the gates hold now.
type FormAssignmentView struct {
	ID            uuid.UUID
	FormID        uuid.UUID
	Rule          eventFormModel.Assignment
	BlocksEnabled bool
	// BlocksNow: the gates hold at this moment (switched on, and past the deadline when it blocks at the deadline).
	BlocksNow bool
	CreatedAt time.Time
}

// RequirementImpactView is how many admitted people (and teams) a requirement still holds.
type RequirementImpactView struct {
	People int
	Teams  int
}

func toFormAssignmentView(a eventFormRepo.Assignment, now time.Time) FormAssignmentView {
	return FormAssignmentView{ID: a.ID, FormID: a.FormID, Rule: a.Rule, BlocksEnabled: a.BlocksEnabled, CreatedAt: a.CreatedAt,
		BlocksNow: eventFormModel.BlocksNow(a.BlocksEnabled, a.Rule.Deadline, a.Rule.AfterDeadline, now)}
}

// blocksOnCreation decides whether a new requirement blocks from the start: by the organizer's word, otherwise only when
// the event has not started (a requirement added to a running event never stops anybody by surprise).
func (u *EventUseCase) blocksOnCreation(ctx context.Context, eventID uuid.UUID, chosen *bool) (bool, error) {
	if chosen != nil {
		return *chosen, nil
	}
	event, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, eventModel.ErrEventNotFound.Err()
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	status := event.Lifecycle.Status(time.Now().UTC())
	return status != eventModel.LifecycleStarted && status != eventModel.LifecycleFinished, nil
}

// ListEventFormAssignments lists the delivery rules of a form.
func (u *EventUseCase) ListEventFormAssignments(ctx context.Context, eventID, formID uuid.UUID) ([]FormAssignmentView, error) {
	if _, err := u.forms.GetForm(ctx, eventID, formID); err != nil {
		return nil, err
	}
	rows, err := u.forms.ListAssignments(ctx, eventID, formID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the assignments of the form").Err()
	}
	now := time.Now().UTC()
	out := make([]FormAssignmentView, 0, len(rows))
	for _, row := range rows {
		out = append(out, toFormAssignmentView(row, now))
	}
	return out, nil
}

func (u *EventUseCase) assignmentOfForm(ctx context.Context, forms *eventFormRepo.Repository, eventID, formID, assignmentID uuid.UUID) (eventFormRepo.Assignment, error) {
	a, err := forms.GetAssignment(ctx, eventID, formID, assignmentID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventFormRepo.Assignment{}, participantModel.ErrEventFormNotFoundForAnswer.Err()
		}
		return eventFormRepo.Assignment{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the assignment").Err()
	}
	return a, nil
}

// GetEventFormAssignmentImpact tells how many admitted people and teams the requirement would stop if it blocked now.
func (u *EventUseCase) GetEventFormAssignmentImpact(ctx context.Context, eventID, formID, assignmentID uuid.UUID) (RequirementImpactView, error) {
	if _, err := u.assignmentOfForm(ctx, u.forms, eventID, formID, assignmentID); err != nil {
		return RequirementImpactView{}, err
	}
	people, teams, err := u.forms.Impact(ctx, assignmentID)
	if err != nil {
		return RequirementImpactView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count who the requirement would stop").Err()
	}
	return RequirementImpactView{People: people, Teams: teams}, nil
}

// SetEventFormAssignmentBlocks switches the gates of a requirement on or off. Switching on carries the number of people
// the organizer saw (GetEventFormAssignmentImpact); if the number has changed since, nothing is switched and the numbers
// now are in the error. Switching off is always allowed.
func (u *EventUseCase) SetEventFormAssignmentBlocks(ctx context.Context, eventID, formID, assignmentID uuid.UUID, enabled bool, expectedPeople int, by uuid.UUID) (FormAssignmentView, error) {
	var view FormAssignmentView
	err := u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		form, err := tx.forms.GetForm(ctx, eventID, formID)
		if err != nil {
			return err
		}
		before, err := tx.assignmentOfForm(ctx, tx.forms, eventID, formID, assignmentID)
		if err != nil {
			return err
		}
		people := 0
		if enabled && !before.BlocksEnabled {
			var teams int
			if people, teams, err = tx.forms.Impact(ctx, assignmentID); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to count who the requirement would stop").Err()
			}
			if checkErr := eventFormModel.CheckImpact(expectedPeople, people); checkErr != nil {
				return participantModel.ErrEventFormImpactChanged.
					WithPublicContext(participantModel.ContextImpactPeople, people).WithPublicContext(participantModel.ContextImpactTeams, teams).Err()
			}
		}
		now := time.Now().UTC()
		if _, err = tx.forms.SetBlocks(ctx, eventID, formID, assignmentID, enabled, now); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to switch the requirement").Err()
		}
		after := before
		after.BlocksEnabled = enabled
		view = toFormAssignmentView(after, now)
		if before.BlocksEnabled == enabled {
			return nil
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionRequirementBlocks,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: form.Title,
			Before: eventJournalModel.Facts{"blocks": before.BlocksEnabled}, After: eventJournalModel.Facts{"blocks": enabled, "people": people}})
	})
	return view, err
}

// DeleteEventFormAssignment takes a rule away. Deliveries nobody has answered are withdrawn; the answered ones stay for the
// organiser to read and hold nobody. One transaction, under the locks of the form and of the deliveries of the rule, so an
// answer that comes at the same moment is either taken before (and stays) or finds nothing to answer.
func (u *EventUseCase) DeleteEventFormAssignment(ctx context.Context, eventID, formID, assignmentID, by uuid.UUID) error {
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		if err := tx.forms.LockForm(ctx, eventID, formID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event form").Err()
		}
		form, err := tx.forms.GetForm(ctx, eventID, formID)
		if err != nil {
			return err
		}
		assignment, err := tx.assignmentOfForm(ctx, tx.forms, eventID, formID, assignmentID)
		if err != nil {
			return err
		}
		if err = tx.forms.LockAssignmentDeliveries(ctx, assignmentID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the deliveries of the rule").Err()
		}
		withdrawn, err := tx.forms.WithdrawAssignmentDeliveries(ctx, assignmentID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to withdraw the deliveries of the rule").Err()
		}
		deleted, err := tx.forms.DeleteAssignment(ctx, eventID, formID, assignmentID, time.Now().UTC())
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to delete the rule").Err()
		}
		if !deleted {
			return participantModel.ErrEventFormNotFoundForAnswer.Err()
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionRequirementRuleDeleted,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: form.Title,
			Before: eventJournalModel.Facts{"trigger": string(assignment.Rule.Trigger), "review": string(assignment.Rule.Review), "blocks": assignment.BlocksEnabled},
			After:  eventJournalModel.Facts{"withdrawn": withdrawn}})
	})
}
