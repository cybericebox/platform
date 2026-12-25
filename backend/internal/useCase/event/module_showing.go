package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
)

// The notices about the modules go this long before the planned start, and once right after it.
const (
	moduleNoticeDay   = 24 * time.Hour
	moduleNoticeHour  = time.Hour
	moduleNoticeAfter = time.Hour
)

// ModuleShowingView says what the organisers are warned about.
type ModuleShowingView struct {
	// Modules are the active modules of the event; Unscheduled those nobody chose a time for, so they never show.
	Modules        int
	Unscheduled    []uuid.UUID
	Started        bool
	Finished       bool
	Visible        int
	NextShowAt     *time.Time
	AwaitingButton bool
}

// HintsSwitchView is the state of the one switch of hints: Enabled of the WithHints tasks show them.
type HintsSwitchView struct{ WithHints, Enabled int }

// moduleShowing reads the settings of the modules against the moment now. A module with every task hidden one by one
// shows nothing. A module whose own end has passed stays on the board (read only), so it counts as visible.
func moduleShowing(modules []eventChallengeRepo.ModuleShowing, lifecycle eventModel.Lifecycle, now time.Time) ModuleShowingView {
	view := ModuleShowingView{Modules: len(modules), Unscheduled: []uuid.UUID{},
		Started:  lifecycle.Configured && lifecycle.HasStarted(now),
		Finished: lifecycle.Configured && lifecycle.Status(now) >= eventModel.LifecycleFinished}
	for _, m := range modules {
		switch {
		case m.OpenMode == eventExerciseModel.OpenNotChosen:
			view.Unscheduled = append(view.Unscheduled, m.ID)
		case m.Tasks == 0:
		case m.ShownAt == nil:
			view.AwaitingButton = true
		case !m.ShownAt.After(now):
			view.Visible++
		case view.NextShowAt == nil || m.ShownAt.Before(*view.NextShowAt):
			at := *m.ShownAt
			view.NextShowAt = &at
		}
	}
	return view
}

func (u *EventUseCase) eventModules(ctx context.Context, eventID uuid.UUID) (eventModel.Event, []eventChallengeRepo.ModuleShowing, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.Event{}, nil, eventModel.ErrEventNotFound.Err()
		}
		return eventModel.Event{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	modules, err := u.eventChallenges.Modules(ctx, eventID)
	if err != nil {
		return eventModel.Event{}, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the modules of the event").Err()
	}
	return e, modules, nil
}

// GetModuleShowing tells which modules never show and whether participants see any.
func (u *EventUseCase) GetModuleShowing(ctx context.Context, eventID uuid.UUID) (ModuleShowingView, error) {
	e, modules, err := u.eventModules(ctx, eventID)
	if err != nil {
		return ModuleShowingView{}, err
	}
	return moduleShowing(modules, e.Lifecycle, time.Now()), nil
}

// SetModulesShowing gives one or many active modules the same "show" setting in one operation; order, part and the
// modules each comes after stay. Solved tasks keep their points whatever the setting becomes.
func (u *EventUseCase) SetModulesShowing(ctx context.Context, eventID uuid.UUID, ids []uuid.UUID, showing eventExerciseModel.Showing) (int, error) {
	ids, err := bulkExerciseIDs(ids)
	if err != nil {
		return 0, err
	}
	if err = showing.Validate(); err != nil {
		return 0, err
	}
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		if lockErr := tx.eventExercises.LockEvent(txCtx, eventID); lockErr != nil {
			return model.ErrPlatform.WithError(lockErr).WithMessage("Failed to lock the event exercises").Err()
		}
		changed, setErr := tx.eventExercises.SetShowing(txCtx, eventID, ids, showing)
		if setErr != nil {
			return model.ErrPlatform.WithError(setErr).WithMessage("Failed to set when the modules show").Err()
		}
		if int(changed) != len(ids) {
			return eventExerciseModel.ErrEventExerciseNotActive.Err()
		}
		entry := eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionShowingUpdated,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, After: showingFacts(showing)}
		if len(ids) == 1 {
			entry.ObjectType, entry.ObjectID = eventJournalModel.ObjectTask, ids[0]
		} else {
			entry.After["modules"] = len(ids)
		}
		return u.journalEntry(txCtx, entry)
	}); err != nil {
		return 0, err
	}
	if err = u.publishAvailableChallenges(ctx, eventID); err != nil {
		return 0, err
	}
	if u.supportsLabAccessPolicy() {
		if err = u.RequestEventLabAccessSyncs(ctx, eventID); err != nil {
			return 0, err
		}
	}
	return len(ids), nil
}

func showingFacts(s eventExerciseModel.Showing) eventJournalModel.Facts {
	facts := eventJournalModel.Facts{"open_mode": int(s.OpenMode), "open_at": timeFact(s.OpenAt), "close_at": timeFact(s.CloseAt)}
	if s.OpenAfterSeconds != nil {
		facts["open_after_minutes"] = int(*s.OpenAfterSeconds / 60)
	}
	if s.CloseAfterSeconds != nil {
		facts["close_after_minutes"] = int(*s.CloseAfterSeconds / 60)
	}
	return facts
}

// GetEventHints reads the state of the switch of hints.
func (u *EventUseCase) GetEventHints(ctx context.Context, eventID uuid.UUID) (HintsSwitchView, error) {
	withHints, enabled, err := u.eventChallenges.TaskHints(ctx, eventID)
	if err != nil {
		return HintsSwitchView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the hints of the event").Err()
	}
	return HintsSwitchView{WithHints: withHints, Enabled: enabled}, nil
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

// emitModuleNotices tells the owner and the managers of an event about modules without a showing time a day and an
// hour before the planned start, and right after the start about an event nobody sees a module of and nothing is
// planned to show. One pass tells the closest moment only.
func (u *EventUseCase) emitModuleNotices(ctx context.Context, now time.Time) error {
	ids, err := u.eventChallenges.EventsNearStart(ctx, now)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list events near their start").Err()
	}
	var errs []error
	for _, id := range ids {
		errs = append(errs, u.noticeModules(ctx, id, now))
	}
	return errors.Join(errs...)
}

func (u *EventUseCase) noticeModules(ctx context.Context, eventID uuid.UUID, now time.Time) error {
	e, modules, err := u.eventModules(ctx, eventID)
	if err != nil {
		return err
	}
	start := e.Lifecycle.StartAt
	var notice eventChallengeRepo.ModuleNotice
	switch {
	case e.Lifecycle.HasStarted(now):
		if now.Sub(start) > moduleNoticeAfter {
			return nil
		}
		notice.Start = &start
	case !now.Before(start):
		return nil // a start by the button that is late: nothing begins until it is pressed
	case start.Sub(now) <= moduleNoticeHour:
		notice.Hour = &start
	case start.Sub(now) <= moduleNoticeDay:
		notice.Day = &start
	default:
		return nil
	}
	view := moduleShowing(modules, e.Lifecycle, now)
	manageURL := u.eventURL(e.Tag) + "manage/exercises"
	var signalType signalModel.Type
	var payload func(manager uuid.UUID) signalModel.Payload
	switch {
	case notice.Start != nil:
		if view.Visible > 0 || view.NextShowAt != nil || view.AwaitingButton {
			return nil
		}
		signalType = signalModel.TypeEventModulesNoneVisible
		payload = func(manager uuid.UUID) signalModel.Payload {
			return &signalModel.EventModulesNoneVisiblePayload{ScopeEventID: e.ID, SubjectUserID: manager, EventTag: e.Tag, EventName: e.Name,
				ManageURL: manageURL, StartAt: kyivTime(start)}
		}
	default:
		if len(view.Unscheduled) == 0 {
			return nil
		}
		signalType = signalModel.TypeEventModulesUnscheduled
		payload = func(manager uuid.UUID) signalModel.Payload {
			return &signalModel.EventModulesUnscheduledPayload{ScopeEventID: e.ID, SubjectUserID: manager, EventTag: e.Tag, EventName: e.Name,
				ManageURL: manageURL, Count: len(view.Unscheduled), StartAt: kyivTime(start)}
		}
	}

	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	claimed, err := eventChallengeRepo.New(txRepo).MarkModuleNotice(txCtx, eventID, notice)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record the modules notice").Err()
	}
	if !claimed {
		return nil
	}
	organisers, err := txRepo.ListEventRightHolderUserIDs(txCtx, postgres.ListEventRightHolderUserIDsParams{
		EventID: eventID, RightKey: string(inboxModel.EventStaffRight(string(signalType))),
	})
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list the organisers").Err()
	}
	publisher := u.signalPublishers(txRepo)
	for _, organiser := range organisers {
		if err = publisher.Publish(txCtx, signalType, payload(organiser)); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to publish the modules notice").Err()
		}
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the modules notice").Err()
	}
	return nil
}
