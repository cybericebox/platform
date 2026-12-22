package event

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/eventChallengeRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/eventManagerRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	signalModel "github.com/cybericebox/backend/internal/model/signal"
)

// The notices about tasks still hidden go this long before the planned start, and once right after it.
const (
	hiddenNoticeDay   = 24 * time.Hour
	hiddenNoticeHour  = time.Hour
	hiddenNoticeAfter = time.Hour
)

// HiddenTasksView is what the organisers' strip shows.
type HiddenTasksView struct {
	// Total is every task of the event; Hidden the ones participants will not see that nothing else explains.
	Total, Hidden int
	// Intended: the organisers declared exactly this hidden set intended.
	Intended bool
	// Finished: the event is over, nothing to warn about.
	Finished bool
}

// HintsSwitchView is the state of the one switch of hints: Enabled of the WithHints tasks show them.
type HintsSwitchView struct{ WithHints, Enabled int }

// countedHidden are the hidden tasks that look forgotten. A task of a part that has not begun yet, and a task whose set
// has an opening time still ahead, are not counted: the organisers planned when they appear.
func countedHidden(flags []eventChallengeRepo.TaskFlag, lifecycle eventModel.Lifecycle, now time.Time) (ids, exercises []uuid.UUID) {
	started := lifecycle.Configured && lifecycle.HasStarted(now)
	// Before the start, a part that opens together with the event counts.
	ref := now
	if lifecycle.Configured && lifecycle.StartAt.After(ref) {
		ref = lifecycle.StartAt
	}
	for _, f := range flags {
		if f.Published || (f.OpenAt != nil && f.OpenAt.After(now)) {
			continue
		}
		if f.PartOpensAt != nil && !f.PartOpensWithEvent {
			if f.PartOpensAt.After(ref) || (started && f.PartStartMode == int16(eventModel.StartByButton) && f.PartStartedAt == nil) {
				continue
			}
		}
		ids = append(ids, f.ID)
		if !slices.Contains(exercises, f.EventExerciseID) {
			exercises = append(exercises, f.EventExerciseID)
		}
	}
	return ids, exercises
}

func sameTasks(a, b []uuid.UUID) bool { return len(a) > 0 && sameIDSet(a, b) }

func (u *EventUseCase) taskFlags(ctx context.Context, eventID uuid.UUID) (eventModel.Event, []eventChallengeRepo.TaskFlag, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.Event{}, nil, eventModel.ErrEventNotFound.Err()
		}
		return eventModel.Event{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	flags, err := u.eventChallenges.TaskFlags(ctx, eventID)
	if err != nil {
		return eventModel.Event{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the tasks of the event").Err()
	}
	return e, flags, nil
}

// GetHiddenTasks counts the tasks participants will not see.
func (u *EventUseCase) GetHiddenTasks(ctx context.Context, eventID uuid.UUID) (HiddenTasksView, error) {
	e, flags, err := u.taskFlags(ctx, eventID)
	if err != nil {
		return HiddenTasksView{}, err
	}
	now := time.Now()
	ids, _ := countedHidden(flags, e.Lifecycle, now)
	state, err := u.eventChallenges.HiddenState(ctx, eventID)
	if err != nil {
		return HiddenTasksView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the hidden tasks state").Err()
	}
	finished := e.Lifecycle.Configured && e.Lifecycle.Status(now) >= eventModel.LifecycleFinished
	return HiddenTasksView{Total: len(flags), Hidden: len(ids), Intended: sameTasks(ids, state.IntendedIDs), Finished: finished}, nil
}

// ShowHiddenTasks shows every counted hidden task at once (with its whole set: a set is all-or-nothing).
func (u *EventUseCase) ShowHiddenTasks(ctx context.Context, eventID uuid.UUID) (HiddenTasksView, error) {
	e, flags, err := u.taskFlags(ctx, eventID)
	if err != nil {
		return HiddenTasksView{}, err
	}
	ids, exercises := countedHidden(flags, e.Lifecycle, time.Now())
	if len(ids) == 0 {
		return u.GetHiddenTasks(ctx, eventID)
	}
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		for _, exercise := range exercises {
			if setErr := tx.eventChallenges.SetPublishedForExercise(txCtx, exercise, true); setErr != nil {
				return model.ErrPlatform.WithError(setErr).WithMessage("Failed to update set visibility").Err()
			}
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionHiddenTasksShown,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, After: eventJournalModel.Facts{"tasks": len(ids), "sets": len(exercises)}})
	}); err != nil {
		return HiddenTasksView{}, err
	}
	if err = u.publishAvailableChallenges(ctx, eventID); err != nil {
		return HiddenTasksView{}, err
	}
	if u.supportsLabAccessPolicy() {
		if err = u.RequestEventLabAccessSyncs(ctx, eventID); err != nil {
			return HiddenTasksView{}, err
		}
	}
	return u.GetHiddenTasks(ctx, eventID)
}

// IntendHiddenTasks declares the current hidden set intended: no strip and no notices until the set changes.
func (u *EventUseCase) IntendHiddenTasks(ctx context.Context, eventID uuid.UUID) (HiddenTasksView, error) {
	e, flags, err := u.taskFlags(ctx, eventID)
	if err != nil {
		return HiddenTasksView{}, err
	}
	ids, _ := countedHidden(flags, e.Lifecycle, time.Now())
	if len(ids) > 0 {
		if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
			if setErr := tx.eventChallenges.SetHiddenIntended(txCtx, eventID, ids); setErr != nil {
				return model.ErrPlatform.WithError(setErr).WithMessage("Failed to keep the intended hidden tasks").Err()
			}
			return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionHiddenTasksIntended,
				ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, After: eventJournalModel.Facts{"tasks": len(ids)}})
		}); err != nil {
			return HiddenTasksView{}, err
		}
	}
	return u.GetHiddenTasks(ctx, eventID)
}

// GetEventHints reads the state of the switch of hints.
func (u *EventUseCase) GetEventHints(ctx context.Context, eventID uuid.UUID) (HintsSwitchView, error) {
	_, flags, err := u.taskFlags(ctx, eventID)
	if err != nil {
		return HintsSwitchView{}, err
	}
	var view HintsSwitchView
	for _, f := range flags {
		if !f.HasHints {
			continue
		}
		view.WithHints++
		if f.HintsEnabled {
			view.Enabled++
		}
	}
	return view, nil
}

// SetEventHints switches the hints of every task that has them. Costs and opened hints stay; a task can still be
// switched on its own afterwards.
func (u *EventUseCase) SetEventHints(ctx context.Context, eventID uuid.UUID, enabled bool) (HintsSwitchView, error) {
	if err := u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		changed, setErr := tx.eventChallenges.SetHintsForEvent(txCtx, eventID, enabled)
		if setErr != nil {
			return model.ErrPlatform.WithError(setErr).WithMessage("Failed to switch the hints").Err()
		}
		if changed == 0 {
			return nil
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionHintsSwitched,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID,
			Before: eventJournalModel.Facts{"hints_enabled": !enabled}, After: eventJournalModel.Facts{"hints_enabled": enabled, "tasks": int(changed)}})
	}); err != nil {
		return HintsSwitchView{}, err
	}
	return u.GetEventHints(ctx, eventID)
}

// emitHiddenTaskNotices tells the owner and the managers of an event about tasks still hidden a day and an hour before
// the planned start and right after the start. One pass tells the closest moment only.
func (u *EventUseCase) emitHiddenTaskNotices(ctx context.Context, now time.Time) error {
	ids, err := u.eventChallenges.EventsNearStart(ctx, now)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list events near their start").Err()
	}
	var errs []error
	for _, id := range ids {
		errs = append(errs, u.noticeHiddenTasks(ctx, id, now))
	}
	return errors.Join(errs...)
}

func (u *EventUseCase) noticeHiddenTasks(ctx context.Context, eventID uuid.UUID, now time.Time) error {
	e, flags, err := u.taskFlags(ctx, eventID)
	if err != nil {
		return err
	}
	start := e.Lifecycle.StartAt
	var notice eventChallengeRepo.HiddenTaskNotice
	switch {
	case e.Lifecycle.HasStarted(now):
		if now.Sub(start) > hiddenNoticeAfter {
			return nil
		}
		notice.Start = &start
	case !now.Before(start):
		return nil // a start by the button that is late: nothing begins until it is pressed
	case start.Sub(now) <= hiddenNoticeHour:
		notice.Hour = &start
	case start.Sub(now) <= hiddenNoticeDay:
		notice.Day = &start
	default:
		return nil
	}
	hidden, _ := countedHidden(flags, e.Lifecycle, now)
	if len(hidden) == 0 {
		return nil
	}
	state, err := u.eventChallenges.HiddenState(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the hidden tasks state").Err()
	}
	if sameTasks(hidden, state.IntendedIDs) {
		return nil
	}

	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	claimed, err := eventChallengeRepo.New(txRepo).MarkHiddenNotice(txCtx, eventID, notice)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record the hidden tasks notice").Err()
	}
	if !claimed {
		return nil
	}
	managers, err := eventManagerRepo.New(txRepo).List(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list the organisers").Err()
	}
	publisher := u.signalPublishers(txRepo)
	for _, manager := range managers {
		if manager.Role != eventManagerModel.RoleOwner && manager.Role != eventManagerModel.RoleManager {
			continue
		}
		if err = publisher.Publish(txCtx, signalModel.TypeEventTasksHidden, &signalModel.EventTasksHiddenPayload{
			ScopeEventID: e.ID, SubjectUserID: manager.UserID, EventTag: e.Tag, EventName: e.Name, ManageURL: u.eventURL(e.Tag) + "manage/exercises",
			Count: len(hidden), StartAt: kyivTime(start),
		}); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to publish the hidden tasks notice").Err()
		}
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the hidden tasks notice").Err()
	}
	return nil
}
