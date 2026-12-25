package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	eventFormRepo "github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	eventRepo "github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
)

const (
	// requirementNearWindow is how long before the deadline the automatic reminder goes.
	requirementNearWindow = 24 * time.Hour
	// requirementManualInterval is how often one person can be reminded by hand.
	requirementManualInterval = 6 * time.Hour
	// requirementReminderBatch is how many reminders one pass sends of one kind.
	requirementReminderBatch = 200
)

// emitRequirementReminders sends the automatic reminders of requirements: one before the deadline and one when it has passed,
// to the people who have not answered. A reminder is claimed and published in one transaction, so it goes once per delivery
// and a failed pass is retried by the next one.
func (u *EventUseCase) emitRequirementReminders(ctx context.Context, now time.Time) error {
	return errors.Join(
		u.remindRequirements(ctx, signalModel.TypeParticipantRequirementDeadlineNear, func(ctx context.Context, forms *eventFormRepo.Repository) ([]eventFormRepo.ReminderTarget, error) {
			return forms.ClaimNearReminders(ctx, now, requirementNearWindow, requirementReminderBatch)
		}),
		u.remindRequirements(ctx, signalModel.TypeParticipantRequirementOverdue, func(ctx context.Context, forms *eventFormRepo.Repository) ([]eventFormRepo.ReminderTarget, error) {
			return forms.ClaimOverdueReminders(ctx, now, requirementReminderBatch)
		}),
	)
}

func (u *EventUseCase) remindRequirements(ctx context.Context, typ signalModel.Type, claim func(context.Context, *eventFormRepo.Repository) ([]eventFormRepo.ReminderTarget, error)) error {
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	targets, err := claim(txCtx, eventFormRepo.New(txRepo))
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to claim the requirement reminders").Err()
	}
	if len(targets) == 0 {
		return nil
	}
	if err = u.publishRequirementNotices(txCtx, txRepo, typ, targets, uuid.Nil); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the requirement reminders").Err()
	}
	return nil
}

// publishRequirementNotices writes one notice to each target; typ is the kind to use, or the reminder kind that fits the
// deadline of the target when it is the plain reminder (the hand of an organiser).
func (u *EventUseCase) publishRequirementNotices(ctx context.Context, repo IRepository, typ signalModel.Type, targets []eventFormRepo.ReminderTarget, by uuid.UUID) error {
	events := map[uuid.UUID]*requirementEvent{}
	publisher := u.signalPublishers(repo)
	now := time.Now().UTC()
	for _, target := range targets {
		info := events[target.EventID]
		if info == nil {
			e, err := eventRepo.New(repo).GetByID(ctx, target.EventID)
			if err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to get event for the reminder").Err()
			}
			info = &requirementEvent{tag: e.Tag, name: e.Name}
			events[target.EventID] = info
		}
		kind := typ
		payload := signalModel.RequirementNoticePayload{ScopeEventID: target.EventID, ActorUserID: by, SubjectUserID: target.UserID,
			EventTag: info.tag, EventName: info.name, EventURL: u.eventURL(info.tag), FormTitle: target.FormTitle}
		if target.Deadline != nil {
			payload.DeadlineAt = kyivTime(*target.Deadline)
		}
		if typ == signalModel.TypeParticipantRequirementReminder {
			switch {
			case target.Deadline == nil:
			case target.Deadline.After(now):
				kind = signalModel.TypeParticipantRequirementDeadlineNear
			default:
				kind = signalModel.TypeParticipantRequirementOverdue
			}
		}
		if err := publisher.Publish(ctx, kind, &payload); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to queue the reminder").Err()
		}
	}
	return nil
}

type requirementEvent struct{ tag, name string }

// RemindEventFormAssignment reminds, by the hand of an organiser, the people of a rule who have not answered (never one whose
// answer waits for a check) and who were not reminded in the last hours. It answers how many were written to.
func (u *EventUseCase) RemindEventFormAssignment(ctx context.Context, eventID, formID, assignmentID, by uuid.UUID) (int, error) {
	if u.signalPublishers == nil {
		return 0, model.ErrPlatform.WithMessage("Event notifications are not configured").Err()
	}
	count := 0
	err := u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		form, err := tx.forms.GetForm(ctx, eventID, formID)
		if err != nil {
			return err
		}
		if _, err = tx.assignmentOfForm(ctx, tx.forms, eventID, formID, assignmentID); err != nil {
			return err
		}
		targets, err := tx.forms.ClaimManualReminders(ctx, assignmentID, time.Now().UTC(), requirementManualInterval)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to claim the reminders").Err()
		}
		count = len(targets)
		if count == 0 {
			return nil
		}
		if err = tx.publishRequirementNotices(ctx, tx.repo, signalModel.TypeParticipantRequirementReminder, targets, by); err != nil {
			return err
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionRequirementReminded,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: form.Title,
			After: eventJournalModel.Facts{"people": count}})
	})
	return count, err
}

// SetEventFormAssignmentRemind switches the automatic reminders of a rule on or off.
func (u *EventUseCase) SetEventFormAssignmentRemind(ctx context.Context, eventID, formID, assignmentID uuid.UUID, enabled bool, by uuid.UUID) error {
	return u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		form, err := tx.forms.GetForm(ctx, eventID, formID)
		if err != nil {
			return err
		}
		assignment, err := tx.assignmentOfForm(ctx, tx.forms, eventID, formID, assignmentID)
		if err != nil {
			return err
		}
		if enabled && assignment.Rule.Deadline == nil {
			return participantModel.ErrParticipantFormInvalid.WithMessage("the automatic reminders need a deadline").Err()
		}
		changed, err := tx.forms.SetRemind(ctx, eventID, formID, assignmentID, enabled, time.Now().UTC())
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to switch the reminders").Err()
		}
		if !changed {
			return participantModel.ErrEventFormNotFoundForAnswer.Err()
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionRequirementRemindSwitched,
			ObjectType: eventJournalModel.ObjectForm, ObjectID: formID, ObjectLabel: form.Title,
			Before: eventJournalModel.Facts{"remind": assignment.Rule.Remind}, After: eventJournalModel.Facts{"remind": enabled}})
	})
}
