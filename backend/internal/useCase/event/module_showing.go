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
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// The notices about the modules go this long before the planned opening of a part, and once right after it.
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
	// Empty is the opening of a part (started, or within a day) with nothing to solve; nil when there is none.
	Empty *EmptyOpening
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
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return ModuleShowingView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	now := time.Now()
	view := moduleShowing(modules, e.Lifecycle, now)
	view.Empty = emptyNow(modules, e.Lifecycle, stages, now)
	return view, nil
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
	if s.ShownBeforeOpen != nil {
		facts["shown_before_open"] = *s.ShownBeforeOpen
	}
	if s.KeptAfterClose.Set && s.KeptAfterClose.Value != nil {
		facts["kept_after_close"] = *s.KeptAfterClose.Value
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

// emitModuleNotices tells the owner and the managers of an event, for every part: a day and an hour before its planned
// opening and right after it, that participants will see (or see) no task and why; a day and an hour before, about
// modules without a showing time. One pass tells the closest moment only. A notice about an empty board closes itself
// once a task is on the board.
func (u *EventUseCase) emitModuleNotices(ctx context.Context, now time.Time) error {
	errs := []error{u.closeModuleNotices(ctx, now)}
	ids, err := u.eventChallenges.EventsNearStart(ctx, now)
	if err != nil {
		return errors.Join(append(errs, model.ErrPlatform.WithError(err).WithMessage("Failed to list events near their start").Err())...)
	}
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
	if e.Lifecycle.Status(now) >= eventModel.LifecycleFinished {
		return nil
	}
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	openings := moduleOpenings(e.Lifecycle, stages)
	var errs []error
	for i, o := range openings {
		if o.over(now) {
			continue
		}
		var notice eventChallengeRepo.ModuleNotice
		at := o.at
		switch {
		case !at.After(now):
			// A start by the button that is late: nothing begins until it is pressed.
			if o.waiting || now.Sub(at) > moduleNoticeAfter {
				continue
			}
			notice.Start = &at
		case at.Sub(now) <= moduleNoticeHour:
			notice.Hour = &at
		case at.Sub(now) <= moduleNoticeDay:
			notice.Day = &at
		default:
			continue
		}
		manageURL := u.eventURL(e.Tag) + "manage/modules"
		if empty := emptyOpening(modules, openings, o, now); empty != nil {
			// A later opening was planned on purpose: only the note a day before.
			if empty.Reason == EmptyLater && notice.Day == nil {
				continue
			}
			texts := usertext.EmptyBoard(usertext.EmptyBoardFacts{PartName: o.name, PartNumber: o.number, Parts: len(openings),
				Started: notice.Start != nil, Reason: empty.Reason, StartAt: kyivTime(at), OpensAt: kyivTimeOf(empty.OpensAt)})
			errs = append(errs, u.publishModuleNotice(ctx, eventID, o.key(), notice, signalModel.TypeEventModulesNoneVisible,
				func(manager uuid.UUID) signalModel.Payload {
					return &signalModel.EventModulesNoneVisiblePayload{ScopeEventID: e.ID, SubjectUserID: manager, EventTag: e.Tag, EventName: e.Name,
						ManageURL: manageURL, StartAt: kyivTime(at), PartID: o.key(), PartName: texts.Part, Reason: texts.Reason,
						Headline: texts.Headline, Sentence: texts.Sentence, HeadlineEn: texts.HeadlineEn, SentenceEn: texts.SentenceEn}
				}))
			continue
		}
		if notice.Start != nil {
			continue
		}
		// Modules of the whole event are told about once, with the first part.
		unscheduled := 0
		for _, m := range modules {
			own := m.StageID == nil && i == 0 || m.StageID != nil && o.partID != nil && *m.StageID == *o.partID
			if own && m.OpenMode == eventExerciseModel.OpenNotChosen {
				unscheduled++
			}
		}
		if unscheduled == 0 {
			continue
		}
		errs = append(errs, u.publishModuleNotice(ctx, eventID, o.key(), notice, signalModel.TypeEventModulesUnscheduled,
			func(manager uuid.UUID) signalModel.Payload {
				return &signalModel.EventModulesUnscheduledPayload{ScopeEventID: e.ID, SubjectUserID: manager, EventTag: e.Tag, EventName: e.Name,
					ManageURL: manageURL, Count: unscheduled, StartAt: kyivTime(at)}
			}))
	}
	return errors.Join(errs...)
}

func (u *EventUseCase) publishModuleNotice(ctx context.Context, eventID, partID uuid.UUID, notice eventChallengeRepo.ModuleNotice,
	signalType signalModel.Type, payload func(manager uuid.UUID) signalModel.Payload) error {
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	claimed, err := eventChallengeRepo.New(txRepo).MarkModuleNotice(txCtx, eventID, partID, notice)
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

// closeModuleNotices closes the open notices about an empty board whose reason is gone: a task is on the board for that
// opening, or the opening itself is no longer ahead or running.
func (u *EventUseCase) closeModuleNotices(ctx context.Context, now time.Time) error {
	refs, err := u.eventChallenges.OpenModuleNoticeRefs(ctx)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list the open modules notices").Err()
	}
	var errs []error
	for _, ref := range refs {
		errs = append(errs, u.closeModuleNotice(ctx, ref, now))
	}
	return errors.Join(errs...)
}

func (u *EventUseCase) closeModuleNotice(ctx context.Context, ref string, now time.Time) error {
	eventID, partID, ok := inboxModel.ModulesRefParts(ref)
	if !ok {
		return nil
	}
	resolution := inboxModel.ResolutionExpired
	e, modules, err := u.eventModules(ctx, eventID)
	switch {
	case errors.Is(err, eventModel.ErrEventNotFound.Err()):
	case err != nil:
		return err
	case e.Lifecycle.Status(now) < eventModel.LifecycleFinished:
		stages, listErr := u.stages.List(ctx, eventID)
		if listErr != nil {
			return model.ErrPlatform.WithError(listErr).WithMessage("Failed to list event stages").Err()
		}
		openings := moduleOpenings(e.Lifecycle, stages)
		for _, o := range openings {
			if o.key() != partID || o.over(now) {
				continue
			}
			if emptyOpening(modules, openings, o, now) != nil {
				return nil
			}
			resolution = inboxModel.ResolutionFixed
		}
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if _, err = txRepo.ResolveInboxBySubjectRef(txCtx, postgres.ResolveInboxBySubjectRefParams{SubjectRef: ref, Resolution: string(resolution)}); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to close the modules notice").Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the closed modules notice").Err()
	}
	return nil
}

func kyivTimeOf(at *time.Time) string {
	if at == nil {
		return ""
	}
	return kyivTime(*at)
}
