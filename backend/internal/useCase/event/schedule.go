package event

import (
	"context"
	"crypto/sha256"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	"github.com/cybericebox/platform/backend/pkg/err"
)

// The whole time of an event is one form with one save: publication, the parts and the closing are written together,
// and only the schedule they end up as is checked.

// EventScheduleView is what that form reads.
type EventScheduleView struct {
	Lifecycle EventLifecycleView
	Parts     []EventStageView
	// Version changes with the event and with any of its parts; the save sends it back.
	Version string
}

// SaveScheduleInput is the whole schedule. A part with an ID is that part as it must be, a part without one is new,
// and a part of the event that is not listed is deleted.
type SaveScheduleInput struct {
	Version    string
	JoinPolicy eventModel.JoinPolicy
	PublishAt  time.Time
	WithdrawAt *time.Time
	// ReadyBy left out keeps its value.
	ReadyBy OptionalTime
	Parts   []SchedulePartInput
	// ConfirmRating accepts that a new weight changes the places of the teams of a part that has begun.
	ConfirmRating bool
}

// SchedulePartInput is one part of the form. A nil ClosesAt is a part with no end; the nil pointers below keep the value
// of an existing part and take the default for a new one.
type SchedulePartInput struct {
	ID                  *uuid.UUID
	Name                string
	OpensAt             time.Time
	ClosesAt            *time.Time
	StartMode           eventModel.StartMode
	CountdownSeconds    *int
	KeepReadable        *bool
	RatingWeight        *int
	LabRetentionMinutes OptionalLimit
}

func scheduleVersion(e eventModel.Event, stages []eventModel.Stage) string {
	h := sha256.New()
	_, _ = fmt.Fprint(h, e.UpdatedAt.UTC().UnixMicro())
	for _, s := range stages {
		_, _ = fmt.Fprint(h, ";", s.ID, ":", s.UpdatedAt.UTC().UnixMicro())
	}
	return strconv.Itoa(len(stages)) + "." + fmt.Sprintf("%x", h.Sum(nil)[:12])
}

// GetEventSchedule reads the form of the time of an event.
func (u *EventUseCase) GetEventSchedule(ctx context.Context, id uuid.UUID) (EventScheduleView, error) {
	// The version is taken first: a change between the reads then refuses the save instead of being overwritten.
	e, failure := u.events.GetByID(ctx, id)
	if failure != nil {
		if repositoryTools.IsObjectNotFoundError(failure) {
			return EventScheduleView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventScheduleView{}, model.ErrPlatform.WithError(failure).WithMessage("Failed to get event").Err()
	}
	stages, failure := u.stages.List(ctx, id)
	if failure != nil {
		return EventScheduleView{}, model.ErrPlatform.WithError(failure).WithMessage("Failed to list event stages").Err()
	}
	lifecycle, failure := u.GetEventLifecycle(ctx, id)
	if failure != nil {
		return EventScheduleView{}, failure
	}
	now := time.Now()
	parts := toStageViews(stages, now)
	u.fillStageLeads(ctx, id, stages, parts, now)
	return EventScheduleView{Lifecycle: lifecycle, Parts: parts, Version: scheduleVersion(e, stages)}, nil
}

// keep returns the stored moment when the sent one is the same to the second: a form does not carry microseconds, and
// a moment nobody touched must not read as a change.
func keep(stored, sent time.Time) time.Time {
	if stored.Truncate(time.Second).Equal(sent.Truncate(time.Second)) {
		return stored
	}
	return sent
}

func keepPointer(stored, sent *time.Time) *time.Time {
	if stored == nil || sent == nil {
		return sent
	}
	v := keep(*stored, *sent)
	return &v
}

// schedulePlan is the difference between the parts stored and the parts sent.
type schedulePlan struct {
	// all are the parts as they must be, in the order sent.
	all     []eventModel.Stage
	created []eventModel.Stage
	changed []eventModel.Stage
	deleted []eventModel.Stage
	before  map[uuid.UUID]eventModel.Stage
}

func samePart(a, b eventModel.Stage) bool {
	a.UpdatedAt = b.UpdatedAt
	return a.Name == b.Name && a.OpensAt.Equal(b.OpensAt) && sameInstantPointer(a.ClosesAt, b.ClosesAt) && a.StartMode == b.StartMode &&
		a.CountdownSeconds == b.CountdownSeconds && a.KeepReadable == b.KeepReadable && a.RatingWeight == b.RatingWeight && sameMinutes(a.LabRetentionMinutes, b.LabRetentionMinutes)
}

func sameMinutes(a, b *int32) bool { return a == nil && b == nil || a != nil && b != nil && *a == *b }

func planSchedule(eventID uuid.UUID, existing []eventModel.Stage, in SaveScheduleInput, now time.Time) (schedulePlan, error) {
	plan := schedulePlan{before: make(map[uuid.UUID]eventModel.Stage, len(existing))}
	for _, s := range existing {
		plan.before[s.ID] = s
	}
	listed := make(map[uuid.UUID]bool, len(in.Parts))
	for index, p := range in.Parts {
		part, failure := plannedPart(eventID, p, plan.before, listed, in.ConfirmRating, len(existing) == 0, now)
		if failure != nil {
			return schedulePlan{}, err.AddPublicContext(failure, "part", index)
		}
		plan.all = append(plan.all, part)
		switch was, stored := plan.before[part.ID]; {
		case !stored:
			plan.created = append(plan.created, part)
		case !samePart(was, part):
			plan.changed = append(plan.changed, part)
		}
	}
	for _, s := range existing {
		if !listed[s.ID] {
			plan.deleted = append(plan.deleted, s)
		}
	}
	return plan, nil
}

func plannedPart(eventID uuid.UUID, p SchedulePartInput, stored map[uuid.UUID]eventModel.Stage, listed map[uuid.UUID]bool, confirmed, firstSave bool, now time.Time) (eventModel.Stage, error) {
	countdown := eventModel.DefaultCountdownSeconds
	if p.ID == nil {
		if p.CountdownSeconds != nil {
			countdown = *p.CountdownSeconds
		}
		part, failure := eventModel.NewStage(eventID, p.Name, p.OpensAt, p.ClosesAt, now)
		if failure != nil {
			return eventModel.Stage{}, err.AddPublicContext(failure, "field", "ClosesAt")
		}
		// A part added to a saved schedule cannot be over already; the first save may describe what has begun.
		if !firstSave && part.Ended(now) {
			return eventModel.Stage{}, err.AddPublicContext(eventModel.ErrEventStageInvalid.Err(), "field", "ClosesAt")
		}
		if failure = part.SetRun(eventModel.StageKindTasks, p.StartMode, countdown); failure != nil {
			return eventModel.Stage{}, err.AddPublicContext(failure, "field", "StartMode")
		}
		if p.KeepReadable != nil {
			part.KeepReadable = *p.KeepReadable
		}
		if p.RatingWeight != nil {
			if *p.RatingWeight < 0 || *p.RatingWeight > eventModel.MaxRatingWeight {
				return eventModel.Stage{}, err.AddPublicContext(eventModel.ErrEventStageRatingWeight.Err(), "field", "RatingWeight")
			}
			part.RatingWeight = *p.RatingWeight
		}
		if p.LabRetentionMinutes.Set {
			if failure = part.SetLabRetentionMinutes(p.LabRetentionMinutes.Value, now); failure != nil {
				return eventModel.Stage{}, err.AddPublicContext(failure, "field", "LabRetentionMinutes")
			}
		}
		return part, nil
	}
	was, found := stored[*p.ID]
	if !found || listed[*p.ID] {
		return eventModel.Stage{}, eventModel.ErrEventStageNotFound.Err()
	}
	listed[*p.ID] = true
	opens, closes, mode := keep(was.OpensAt, p.OpensAt), keepPointer(was.ClosesAt, p.ClosesAt), p.StartMode
	edited, failure := was.Apply(eventModel.StageEdit{Name: &p.Name, OpensAt: &opens, ClosesAt: closes, NoEnd: closes == nil, StartMode: &mode,
		CountdownSeconds: p.CountdownSeconds, KeepReadable: p.KeepReadable, RatingWeight: p.RatingWeight}, now)
	if failure != nil {
		return eventModel.Stage{}, failure
	}
	if edited.RatingWeight != was.RatingWeight && was.State(now) != eventModel.StageUpcoming && !confirmed {
		return eventModel.Stage{}, err.AddPublicContext(eventModel.ErrEventStageRatingConfirm.Err(), "field", "RatingWeight")
	}
	if p.LabRetentionMinutes.Set {
		if failure = edited.SetLabRetentionMinutes(p.LabRetentionMinutes.Value, now); failure != nil {
			return eventModel.Stage{}, err.AddPublicContext(failure, "field", "LabRetentionMinutes")
		}
	}
	return edited, nil
}

// atScheduleField names the field of the form an error is about.
func atScheduleField(failure error, field string) error {
	return err.AddPublicContext(failure, "field", field)
}

// scheduleLifecycle checks the schedule the form ends up as, and only that.
func scheduleLifecycle(e eventModel.Event, in SaveScheduleInput, parts []eventModel.Stage, now time.Time) (eventModel.Lifecycle, error) {
	none := eventModel.Lifecycle{}
	if len(parts) == 0 {
		return none, eventModel.ErrEventStageLast.Err()
	}
	if len(parts) == 1 && parts[0].ParticipantsMode == eventModel.ParticipantsChosen {
		return none, eventModel.ErrEventStageChosenTeamsSingle.Err()
	}
	was := e.Lifecycle
	publishAt, withdrawAt := in.PublishAt, in.WithdrawAt
	if was.Configured {
		publishAt, withdrawAt = keep(was.PublishAt, publishAt), keepPointer(was.WithdrawAt, withdrawAt)
	}
	// Once publication has happened it stays where it was, so an event that was seen is not hidden again.
	if publishAt.Before(e.AvailableFrom) || was.Published(now) && !publishAt.Equal(was.PublishAt) {
		return none, atScheduleField(eventModel.ErrEventLifecycleInvalid.Err(), "PublishAt")
	}
	if !e.ArchiveAt.IsZero() && withdrawAt != nil && withdrawAt.After(e.ArchiveAt) {
		return none, atScheduleField(eventModel.ErrEventLifecycleInvalid.Err(), "WithdrawAt")
	}
	if failure := eventModel.ValidateStages(parts, publishAt, withdrawAt, e.ArchiveAt); failure != nil {
		return none, failure
	}
	lifecycle := eventModel.Lifecycle{Configured: true, JoinPolicy: in.JoinPolicy, PublishAt: publishAt, WithdrawAt: withdrawAt,
		ManualFinishAt: was.ManualFinishAt, ReadyBy: was.ReadyBy}
	if in.ReadyBy.Set {
		lifecycle.ReadyBy = in.ReadyBy.Value
	}
	lifecycle, failure := lifecycle.WithParts(parts)
	if failure != nil {
		field := "JoinPolicy"
		if in.ReadyBy.Value != nil || was.ReadyBy != nil {
			field = "ReadyBy"
		}
		return none, atScheduleField(failure, field)
	}
	if failure = e.ScoringProfile.ValidateParts(parts); failure != nil {
		return none, atScheduleField(failure, "ClosesAt")
	}
	return lifecycle, nil
}

// SaveEventSchedule writes the whole time of an event in one transaction. An error about one part carries its place in
// the sent list ("part") and the field ("field") in its public context.
func (u *EventUseCase) SaveEventSchedule(ctx context.Context, id uuid.UUID, in SaveScheduleInput, by uuid.UUID) (EventScheduleView, error) {
	if u.uow == nil {
		return EventScheduleView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	config, failure := u.configs.Get(ctx, id)
	if failure != nil && !repositoryTools.IsObjectNotFoundError(failure) {
		return EventScheduleView{}, model.ErrPlatform.WithError(failure).WithMessage("Failed to get event config").Err()
	}
	now := time.Now()
	var was eventModel.Lifecycle
	lifecycle, refit, failure := u.writeSchedule(ctx, id, in, config, by, now, &was)
	if failure != nil {
		return EventScheduleView{}, failure
	}
	u.invalidateLeadPlan(id)
	// «Publish now» while something required is missing: the hold stands before the answer is read.
	u.gateAfterSchedule(ctx, id, was, lifecycle.PublishAt)
	// A closing earlier than the end of the reservation ends the reservation there too.
	shortenedTo, runningLabs, failure := u.shortenReservationToWithdrawal(ctx, id, lifecycle.WithdrawAt, by)
	if failure != nil {
		return EventScheduleView{}, failure
	}
	if refit {
		u.afterRunChange(ctx, id)
	} else if u.supportsLabAccessPolicy() {
		if failure = u.RequestEventLabAccessSyncs(ctx, id); failure != nil {
			return EventScheduleView{}, failure
		}
	}
	view, failure := u.GetEventSchedule(ctx, id)
	if failure != nil {
		return EventScheduleView{}, failure
	}
	view.Lifecycle.ReservationShortenedTo, view.Lifecycle.RunningLabs = shortenedTo, runningLabs
	return view, nil
}

// writeSchedule is the transaction of the save. It says whether the window of an event started by the button moved, so
// that its reservation follows.
func (u *EventUseCase) writeSchedule(ctx context.Context, id uuid.UUID, in SaveScheduleInput, config eventConfigModel.EventConfig, by uuid.UUID, now time.Time, previous *eventModel.Lifecycle) (eventModel.Lifecycle, bool, error) {
	none := eventModel.Lifecycle{}
	ctx, failure := withEventRights(ctx, id)
	if failure != nil {
		return none, false, failure
	}
	txCtx, txRepo, unit, failure := u.uow.UnitOfWork(ctx)
	if failure != nil {
		return none, false, failure
	}
	defer func() { _ = unit.Restore() }()
	if u.lifecycleControls {
		if _, failure = txRepo.LockEventForLabSourceChange(txCtx, id); failure != nil {
			return none, false, failure
		}
	}
	e, failure := eventRepo.New(txRepo).GetByID(txCtx, id)
	if failure != nil {
		if repositoryTools.IsObjectNotFoundError(failure) {
			return none, false, eventModel.ErrEventNotFound.Err()
		}
		return none, false, model.ErrPlatform.WithError(failure).WithMessage("Failed to get event").Err()
	}
	repo := eventStageRepo.New(txRepo)
	existing, failure := repo.List(txCtx, id)
	if failure != nil {
		return none, false, model.ErrPlatform.WithError(failure).WithMessage("Failed to list event stages").Err()
	}
	if in.Version != scheduleVersion(e, existing) {
		return none, false, eventModel.ErrEventModified.Err()
	}
	plan, failure := planSchedule(id, existing, in, now)
	if failure != nil {
		return none, false, failure
	}
	lifecycle, failure := scheduleLifecycle(e, in, plan.all, now)
	if failure != nil {
		return none, false, partByPlace(failure, plan.all)
	}
	if failure = checkTaskDecayHasEnd(txCtx, txRepo, e, plan.all); failure != nil {
		return none, false, partByPlace(atScheduleField(failure, "ClosesAt"), plan.all)
	}
	if failure = requireScheduleRights(ctx, id, plan); failure != nil {
		return none, false, failure
	}
	for _, part := range plan.deleted {
		sets, countErr := repo.CountSets(txCtx, part.ID)
		if countErr != nil {
			return none, false, model.ErrPlatform.WithError(countErr).WithMessage("Failed to count stage sets").Err()
		}
		if part.Opened(now) || sets > 0 {
			return none, false, err.AddPublicContext(eventModel.ErrEventStageNotDeletable.Err(), "partId", part.ID.String())
		}
	}
	if config.Participation == nil {
		return none, false, eventConfigModel.ErrParticipationRequired.Err()
	}
	if lifecycle.RuntimeOpen(now) {
		if _, failure = u.requireEventLaboratories(ctx, id); failure != nil {
			return none, false, failure
		}
	}
	if failure = u.writeParts(txCtx, txRepo, repo, plan, now); failure != nil {
		return none, false, failure
	}

	before := e.Lifecycle
	*previous = before
	expected := e.UpdatedAt
	e.UpdateLifecycle(lifecycle, by, now)
	affected, failure := u.eventsIn(txRepo).UpdateLifecycle(txCtx, e, expected)
	if failure != nil {
		return none, false, model.ErrPlatform.WithError(failure).WithMessage("Failed to update event lifecycle").Err()
	}
	if affected == 0 {
		return none, false, eventModel.ErrEventModified.Err()
	}
	if u.lifecycleControls {
		if failure = u.refreshWholeEventRetentionInTransaction(txCtx, txRepo, e, now); failure != nil {
			return none, false, failure
		}
		if failure = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, id, now); failure != nil {
			return none, false, failure
		}
	}
	// Time decay runs over the window of the event or of a part: moving one moves points already earned.
	moved := !sameWindow(before, lifecycle) || slices.ContainsFunc(plan.changed, func(s eventModel.Stage) bool {
		was := plan.before[s.ID]
		return !was.OpensAt.Equal(s.OpensAt) || !sameInstantPointer(was.ClosesAt, s.ClosesAt)
	})
	if moved {
		if failure = u.announceScoreboardReloadIn(txCtx, txRepo, id, now); failure != nil {
			return none, false, failure
		}
	}
	if b, a := lifecycleFacts(before, lifecycle); len(a) > 0 {
		if failure = u.journalEntry(context.WithValue(txCtx, unitRepoKey{}, txRepo), eventJournalModel.Entry{EventID: id, ActorID: by,
			Action: eventJournalModel.ActionLifecycleUpdated, ObjectType: eventJournalModel.ObjectEvent, ObjectID: id, Before: b, After: a}); failure != nil {
			return none, false, failure
		}
	}
	if failure = unit.Save(); failure != nil {
		return none, false, model.ErrPlatform.WithError(failure).WithMessage("Failed to save the schedule").Err()
	}
	reservation := lifecycle.StartMode == eventModel.StartByButton && !sameWindow(before, lifecycle)
	return lifecycle, reservation, nil
}

// partByPlace adds the place of the part an error names in the sent list.
func partByPlace(failure error, parts []eventModel.Stage) error {
	coded, ok := failure.(interface{ PublicContext() map[string]any })
	if !ok {
		return failure
	}
	partID, _ := coded.PublicContext()["partId"].(string)
	if index := slices.IndexFunc(parts, func(s eventModel.Stage) bool { return s.ID.String() == partID }); index >= 0 {
		return err.AddPublicContext(failure, "part", index)
	}
	return failure
}

// writeParts deletes, moves and creates the parts. Parts may swap places or names, and the database checks every
// statement, so the changed ones first step aside (far back and without a name) and then take their places. Back, not
// ahead: an unchanged last part without an end covers all the time after it opens.
func (u *EventUseCase) writeParts(txCtx context.Context, txRepo IRepository, repo *eventStageRepo.Repository, plan schedulePlan, now time.Time) error {
	journal := func(action string, s eventModel.Stage, before, after eventJournalModel.Facts) error {
		return u.journalEntry(context.WithValue(txCtx, unitRepoKey{}, txRepo), eventJournalModel.Entry{EventID: s.EventID, Action: action,
			ObjectType: eventJournalModel.ObjectStage, ObjectID: s.ID, ObjectLabel: s.Name, Before: before, After: after})
	}
	for _, part := range plan.deleted {
		if u.lifecycleControls {
			if failure := txRepo.RemoveEventStageRuntimeSelections(txCtx, part.ID); failure != nil {
				return failure
			}
		}
		if _, failure := repo.Delete(txCtx, part.EventID, part.ID); failure != nil {
			return classifyStageWriteError(failure, "delete")
		}
		if failure := journal(eventJournalModel.ActionStageDeleted, part, stageFacts(part), nil); failure != nil {
			return failure
		}
	}
	aside := time.Date(1000, 1, 1, 0, 0, 0, 0, time.UTC)
	for i, part := range plan.changed {
		was := plan.before[part.ID]
		parked := was
		from := aside.AddDate(0, 0, 2*i)
		to := from.AddDate(0, 0, 1)
		parked.Name, parked.OpensAt, parked.ClosesAt, parked.UpdatedAt = "", from, &to, now
		expected := was.UpdatedAt
		if _, failure := repo.UpdateGuarded(txCtx, parked, eventStageRepo.StageGuard{ExpectedUpdatedAt: &expected}); failure != nil {
			if repositoryTools.IsObjectNotFoundError(failure) {
				return eventModel.ErrEventModified.Err()
			}
			return classifyStageWriteError(failure, "update")
		}
	}
	for _, part := range plan.changed {
		if _, failure := repo.Update(txCtx, part); failure != nil {
			return classifyStageWriteError(failure, "update")
		}
		if failure := journal(eventJournalModel.ActionStageUpdated, part, stageFacts(plan.before[part.ID]), stageFacts(part)); failure != nil {
			return failure
		}
	}
	for _, part := range plan.created {
		if _, failure := repo.Create(txCtx, part); failure != nil {
			return classifyStageWriteError(failure, "create")
		}
		if failure := journal(eventJournalModel.ActionStageCreated, part, nil, stageFacts(part)); failure != nil {
			return failure
		}
	}
	return nil
}
