package event

import (
	"context"
	"errors"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabAllocationRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabRetentionRepo"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgerrcode"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// EventStageView is a stage with explicit dates and computed state. First and Last describe its place in the order.
type EventStageView struct {
	LabRetentionMinutes *int32
	ID                  uuid.UUID
	Name                string
	OpensAt             time.Time
	ClosesAt            *time.Time
	Kind                eventModel.StageKind
	StartMode           eventModel.StartMode
	StartedAt           *time.Time
	PlannedOpensAt      *time.Time
	PlannedClosesAt     *time.Time
	CountdownSeconds    int
	KeepReadable        bool
	// RatingWeight is the weight of the part in the overall rating (0 keeps it out).
	RatingWeight int
	State        eventModel.StageState
	First        bool
	Last         bool
	// DeployLeadMinutes is the lead before this stage's own opening. A stage that opens with the event shares
	// its initial deployment workload. 0 when the workload cannot be read.
	DeployLeadMinutes int
}

// CreateStageInput is a stage creation request; only the last part may be without an end.
type CreateStageInput struct {
	LabRetentionMinutes *int32
	Name                string
	OpensAt             time.Time
	ClosesAt            *time.Time
	// Kind, StartMode, CountdownSeconds and KeepReadable are optional: the zero values are a tasks part started by
	// the schedule that keeps finished tasks readable.
	Kind             eventModel.StageKind
	StartMode        eventModel.StartMode
	CountdownSeconds *int
	KeepReadable     *bool
	// RatingWeight is optional: left out it is 1.
	RatingWeight *int
}

// UpdateStageInput is a partial update; nil fields keep their value.
type UpdateStageInput struct {
	LabRetentionMinutes OptionalLimit
	Name                *string
	OpensAt             *time.Time
	ClosesAt            *time.Time
	NoEnd               bool
	Kind                *eventModel.StageKind
	StartMode           *eventModel.StartMode
	CountdownSeconds    *int
	KeepReadable        *bool
	RatingWeight        *int
	// CloseNow is "close now": an open stage ends now.
	CloseNow bool
	// ConfirmRating accepts that a new weight changes the places of the teams of a part that has begun.
	ConfirmRating bool
}

func toStageViews(stages []eventModel.Stage, now time.Time) []EventStageView {
	out := make([]EventStageView, 0, len(stages))
	for i, stage := range stages {
		out = append(out, EventStageView{LabRetentionMinutes: stage.LabRetentionMinutes, ID: stage.ID, Name: stage.Name, OpensAt: stage.OpensAt, ClosesAt: stage.ClosesAt,
			Kind: stage.Kind, StartMode: stage.StartMode, StartedAt: stage.StartedAt, PlannedOpensAt: stage.PlannedOpensAt, PlannedClosesAt: stage.PlannedClosesAt,
			CountdownSeconds: stage.CountdownSeconds, KeepReadable: stage.KeepReadable, RatingWeight: stage.RatingWeight, State: stage.State(now), First: i == 0, Last: i == len(stages)-1})
	}
	return out
}

// classifyStageWriteError maps the database guards to the stage errors.
func classifyStageWriteError(err error, action string) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch {
		case pgErr.Code == pgerrcode.ExclusionViolation && pgErr.ConstraintName == "event_stages_no_overlap":
			return eventModel.ErrEventStageOverlap.Err()
		case pgErr.Code == pgerrcode.UniqueViolation && pgErr.ConstraintName == "event_stages_event_name_idx":
			return eventModel.ErrEventStageNameExists.Err()
		case pgErr.Code == pgerrcode.CheckViolation:
			return eventModel.ErrEventStageInvalid.Err()
		case pgErr.Code == pgerrcode.ForeignKeyViolation:
			return eventModel.ErrEventStageNotDeletable.Err()
		}
	}
	return model.ErrPlatform.WithError(err).WithMessage("Failed to " + action + " event stage").Err()
}

func (u *EventUseCase) requestStageSyncs(ctx context.Context, eventID uuid.UUID) error {
	u.invalidateLeadPlan(eventID)
	if !u.supportsLabAccessPolicy() {
		return nil
	}
	return u.RequestEventLabAccessSyncs(ctx, eventID)
}

// ListEventStages returns the event's stages in time order with their computed state.
func (u *EventUseCase) ListEventStages(ctx context.Context, eventID uuid.UUID) ([]EventStageView, error) {
	if _, err := u.events.GetByID(ctx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventModel.ErrEventNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	now := time.Now()
	views := toStageViews(stages, now)
	u.fillStageLeads(ctx, eventID, stages, views, now)
	return views, nil
}

// fillStageLeads sets the computed deploy lead of each stage (a failed read leaves it 0: the lead is informational).
func (u *EventUseCase) fillStageLeads(ctx context.Context, eventID uuid.UUID, stages []eventModel.Stage, views []EventStageView, now time.Time) {
	if len(stages) == 0 {
		return
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return
	}
	sets, extra, err := u.setLoads(ctx, e, now)
	if err != nil {
		return
	}
	lead := u.leadFunc()
	pods := make(map[uuid.UUID]int, len(stages))
	initial := extra
	initialStage := stages[0].OpensAt.Equal(e.Lifecycle.StartAt)
	for _, set := range sets {
		if set.StageID == nil || initialStage && *set.StageID == stages[0].ID {
			initial += set.Pods
			continue
		}
		pods[*set.StageID] += set.Pods
	}
	for i := range views {
		n := pods[views[i].ID]
		if i == 0 && initialStage {
			n = initial
		}
		views[i].DeployLeadMinutes = int((lead(n) + time.Minute - 1) / time.Minute)
	}
}

func (u *EventUseCase) stageEvent(ctx context.Context, repo eventRepo.Queries, eventID uuid.UUID) (eventModel.Event, error) {
	e, err := eventRepo.New(repo).GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.Event{}, eventModel.ErrEventNotFound.Err()
		}
		return eventModel.Event{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if !e.Lifecycle.Configured {
		return eventModel.Event{}, eventModel.ErrEventStageNeedsSchedule.Err()
	}
	return e, nil
}

// CreateEventStage adds a stage (see eventModel.PlanCreateStage for where it lands).
func (u *EventUseCase) CreateEventStage(ctx context.Context, eventID uuid.UUID, in CreateStageInput) (EventStageView, error) {
	if u.uow == nil {
		return EventStageView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	ctx, err := withEventRights(ctx, eventID)
	if err != nil {
		return EventStageView{}, err
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventStageView{}, err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return EventStageView{}, err
		}
	}
	e, err := u.stageEvent(txCtx, txRepo, eventID)
	if err != nil {
		return EventStageView{}, err
	}
	candidate, err := eventModel.NewStage(eventID, in.Name, in.OpensAt, in.ClosesAt, now)
	if err != nil {
		return EventStageView{}, err
	}
	if in.Kind == eventModel.StageKindAttackDefense {
		return EventStageView{}, eventModel.ErrEventStageKindUnsupported.Err()
	}
	countdown := eventModel.DefaultCountdownSeconds
	if in.CountdownSeconds != nil {
		countdown = *in.CountdownSeconds
	}
	if err = candidate.SetRun(in.Kind, in.StartMode, countdown); err != nil {
		return EventStageView{}, err
	}
	if in.KeepReadable != nil {
		candidate.KeepReadable = *in.KeepReadable
	}
	if in.RatingWeight != nil {
		if *in.RatingWeight < 0 || *in.RatingWeight > eventModel.MaxRatingWeight {
			return EventStageView{}, eventModel.ErrEventStageRatingWeight.Err()
		}
		candidate.RatingWeight = *in.RatingWeight
	}

	repo := eventStageRepo.New(txRepo)
	existing, err := repo.List(txCtx, eventID)
	if err != nil {
		return EventStageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	plan, err := eventModel.PlanCreateStage(existing, candidate, e.Lifecycle.PublishAt, e.Lifecycle.WithdrawAt, e.ArchiveAt, now)
	if err != nil {
		return EventStageView{}, err
	}
	if err = plan.Created.SetLabRetentionMinutes(in.LabRetentionMinutes, now); err != nil {
		return EventStageView{}, err
	}
	if _, err = repo.Create(txCtx, plan.Created); err != nil {
		return EventStageView{}, classifyStageWriteError(err, "create")
	}
	if err = u.syncScheduleWithParts(txCtx, txRepo, e, now, rights.EventSettingsEdit); err != nil {
		return EventStageView{}, err
	}
	if u.lifecycleControls {
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, eventID, now); err != nil {
			return EventStageView{}, err
		}
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionStageCreated,
		ObjectType: eventJournalModel.ObjectStage, ObjectID: plan.Created.ID, ObjectLabel: plan.Created.Name,
		After: stageFacts(plan.Created)}); err != nil {
		return EventStageView{}, err
	}
	if err = unit.Save(); err != nil {
		return EventStageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create event stage").Err()
	}
	if err = u.requestStageSyncs(ctx, eventID); err != nil {
		return EventStageView{}, err
	}
	return u.stageView(ctx, eventID, plan.Created.ID, now)
}

func (u *EventUseCase) stageView(ctx context.Context, eventID, stageID uuid.UUID, now time.Time) (EventStageView, error) {
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return EventStageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	views := toStageViews(stages, now)
	u.fillStageLeads(ctx, eventID, stages, views, now)
	for _, view := range views {
		if view.ID == stageID {
			return view, nil
		}
	}
	return EventStageView{}, eventModel.ErrEventStageNotFound.Err()
}

// UpdateEventStage edits a stage by what its state allows (eventModel.Stage.Apply).
func (u *EventUseCase) UpdateEventStage(ctx context.Context, eventID, stageID uuid.UUID, in UpdateStageInput) (EventStageView, error) {
	if u.uow == nil {
		return EventStageView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	ctx, err := withEventRights(ctx, eventID)
	if err != nil {
		return EventStageView{}, err
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventStageView{}, err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return EventStageView{}, err
		}
	}
	e, err := u.stageEvent(txCtx, txRepo, eventID)
	if err != nil {
		return EventStageView{}, err
	}
	repo := eventStageRepo.New(txRepo)
	stages, err := repo.List(txCtx, eventID)
	if err != nil {
		return EventStageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	index := -1
	for i, stage := range stages {
		if stage.ID == stageID {
			index = i
		}
	}
	if index < 0 {
		return EventStageView{}, eventModel.ErrEventStageNotFound.Err()
	}
	if err = eventModel.CheckExpectedVersion(ctx, stages[index].UpdatedAt); err != nil {
		return EventStageView{}, err
	}
	if in.Kind != nil && *in.Kind == eventModel.StageKindAttackDefense {
		return EventStageView{}, eventModel.ErrEventStageKindUnsupported.Err()
	}
	edited, err := stages[index].Apply(eventModel.StageEdit{Name: in.Name, OpensAt: in.OpensAt, ClosesAt: in.ClosesAt, Kind: in.Kind, StartMode: in.StartMode, CountdownSeconds: in.CountdownSeconds, KeepReadable: in.KeepReadable, RatingWeight: in.RatingWeight, CloseNow: in.CloseNow, NoEnd: in.NoEnd},
		now)
	if err != nil {
		return EventStageView{}, err
	}
	// A weight moves the places of everybody in a part that has begun: the organizer confirms it. It is allowed at any time.
	if edited.RatingWeight != stages[index].RatingWeight && stages[index].State(now) != eventModel.StageUpcoming && !in.ConfirmRating {
		return EventStageView{}, eventModel.ErrEventStageRatingConfirm.Err()
	}
	// A change of a time needs the right of the schedule, "close now" the right to run the event; the rest of the part
	// stays with the right of its tasks.
	needed := rights.EventSettingsEdit
	switch {
	case in.CloseNow:
		needed = ""
		if err = requireEventRight(ctx, eventID, rights.EventRun); err != nil {
			return EventStageView{}, err
		}
	case !sameTimes(stages[index], edited):
		if err = requireEventRight(ctx, eventID, rights.EventSettingsEdit); err != nil {
			return EventStageView{}, err
		}
	}
	next := append([]eventModel.Stage(nil), stages...)
	next[index] = edited
	if err = eventModel.ValidateStages(next, e.Lifecycle.PublishAt, e.Lifecycle.WithdrawAt, e.ArchiveAt); err != nil {
		return EventStageView{}, err
	}
	if in.LabRetentionMinutes.Set {
		if err = edited.SetLabRetentionMinutes(in.LabRetentionMinutes.Value, now); err != nil {
			return EventStageView{}, err
		}
	}
	if _, err = repo.Update(txCtx, edited); err != nil {
		return EventStageView{}, classifyStageWriteError(err, "update")
	}
	if err = u.syncScheduleWithParts(txCtx, txRepo, e, now, needed); err != nil {
		return EventStageView{}, err
	}
	if u.lifecycleControls {
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, eventID, now); err != nil {
			return EventStageView{}, err
		}
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionStageUpdated,
		ObjectType: eventJournalModel.ObjectStage, ObjectID: stageID, ObjectLabel: edited.Name,
		Before: stageFacts(stages[index]), After: stageFacts(edited)}); err != nil {
		return EventStageView{}, err
	}
	// Time decay runs over the window of the part: moving it moves points already earned.
	if !edited.OpensAt.Equal(stages[index].OpensAt) || !sameInstantPointer(edited.ClosesAt, stages[index].ClosesAt) {
		if err = u.announceScoreboardReloadIn(txCtx, txRepo, eventID, now); err != nil {
			return EventStageView{}, err
		}
	}
	if err = unit.Save(); err != nil {
		return EventStageView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to update event stage").Err()
	}
	if err = u.requestStageSyncs(ctx, eventID); err != nil {
		return EventStageView{}, err
	}
	return u.stageView(ctx, eventID, stageID, now)
}

// DeleteEventStage removes an upcoming stage without exercises, keeping every other stage unchanged.
func (u *EventUseCase) DeleteEventStage(ctx context.Context, eventID, stageID uuid.UUID) error {
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	ctx, err := withEventRights(ctx, eventID)
	if err != nil {
		return err
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return err
		}
	}
	e, err := eventRepo.New(txRepo).GetByID(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.ErrEventNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	repo := eventStageRepo.New(txRepo)
	stage, err := repo.Get(txCtx, eventID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.ErrEventStageNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event stage").Err()
	}
	sets, err := repo.CountSets(txCtx, stageID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to count stage sets").Err()
	}
	stages, err := repo.List(txCtx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	if err = eventModel.CheckStageDelete(stage, stages, sets, now); err != nil {
		return err
	}
	if u.lifecycleControls {
		if err = txRepo.RemoveEventStageRuntimeSelections(txCtx, stageID); err != nil {
			return err
		}
	}
	if _, err = repo.Delete(txCtx, eventID, stageID); err != nil {
		return classifyStageWriteError(err, "delete")
	}
	if err = u.syncScheduleWithParts(txCtx, txRepo, e, now, rights.EventSettingsEdit); err != nil {
		return err
	}
	if u.lifecycleControls {
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, eventID, now); err != nil {
			return err
		}
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionStageDeleted,
		ObjectType: eventJournalModel.ObjectStage, ObjectID: stageID, ObjectLabel: stage.Name, Before: stageFacts(stage)}); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete event stage").Err()
	}
	return u.requestStageSyncs(ctx, eventID)
}

// SetEventExerciseStage attaches an exercise set to a stage, or to the whole event (nil). Before a stage opens
// everything is free; once it has opened nothing leaves it, and a closed stage accepts nothing new.
func (u *EventUseCase) SetEventExerciseStage(ctx context.Context, eventID, eventExerciseID uuid.UUID, stageID *uuid.UUID) (EventExerciseView, error) {
	if u.uow == nil {
		return EventExerciseView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now()
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventExerciseView{}, err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return EventExerciseView{}, err
		}
	}
	sets := eventExerciseRepo.New(txRepo)
	link, err := sets.GetByID(txCtx, eventID, eventExerciseID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventExerciseView{}, eventExerciseModel.ErrEventExerciseNotFound.Err()
		}
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event exercise").Err()
	}
	if err = link.EnsureActive(); err != nil {
		return EventExerciseView{}, err
	}
	if sameStageID(link.StageID, stageID) {
		return toEventExerciseView(link), nil
	}
	repo := eventStageRepo.New(txRepo)
	var from, to *eventModel.Stage
	if link.StageID != nil {
		stage, getErr := repo.Get(txCtx, eventID, *link.StageID)
		if getErr != nil {
			return EventExerciseView{}, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event stage").Err()
		}
		from = &stage
	}
	if stageID != nil {
		stage, getErr := repo.Get(txCtx, eventID, *stageID)
		if getErr != nil {
			if repositoryTools.IsObjectNotFoundError(getErr) {
				return EventExerciseView{}, eventModel.ErrEventStageNotFound.Err()
			}
			return EventExerciseView{}, model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event stage").Err()
		}
		to = &stage
	}
	if err = eventModel.CheckSetMove(from, to, now); err != nil {
		return EventExerciseView{}, err
	}
	// The big tasks it waits for and the ones that wait for it must stay reachable for every team after the move.
	world, err := u.loadAfterWorld(txCtx, txRepo, eventID)
	if err != nil {
		return EventExerciseView{}, err
	}
	world.stageOf[eventExerciseID] = stageID
	if err = world.check(func(task, after uuid.UUID) bool { return task == eventExerciseID || after == eventExerciseID }); err != nil {
		return EventExerciseView{}, err
	}
	if u.lifecycleControls {
		all, err := eventLabAllocationRepo.New(txRepo).Labs(txCtx, eventID)
		if err != nil {
			return EventExerciseView{}, err
		}
		teams := map[uuid.UUID]bool{}
		for _, l := range all {
			if l.EventExerciseID == eventExerciseID {
				teams[l.TeamID] = true
			}
		}
		for _, team := range orderedTeamIDs(teams) {
			if err = eventLabRepo.New(txRepo).LockAdmission(txCtx, team); err != nil {
				return EventExerciseView{}, err
			}
		}
		for _, snapshot := range all {
			if snapshot.EventExerciseID != eventExerciseID {
				continue
			}
			l, err := eventLabRepo.New(txRepo).Lock(txCtx, snapshot.ID)
			if err != nil {
				return EventExerciseView{}, err
			}
			l.CaptureRuntimeStage(link.StageID, now)
			if _, err = eventLabRepo.New(txRepo).Update(txCtx, l, l.Revision); err != nil {
				return EventExerciseView{}, err
			}
		}
		if err = eventLabRetentionRepo.New(txRepo).RemoveSetSelections(txCtx, eventID, eventExerciseID); err != nil {
			return EventExerciseView{}, err
		}
	}
	moved, err := sets.SetStage(txCtx, eventID, eventExerciseID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventExerciseView{}, eventExerciseModel.ErrEventExerciseNotActive.Err()
		}
		return EventExerciseView{}, classifyStageWriteError(err, "move set to")
	}
	if u.lifecycleControls {
		if stageID != nil {
			all, pinErr := eventLabAllocationRepo.New(txRepo).Labs(txCtx, eventID)
			if pinErr != nil {
				return EventExerciseView{}, pinErr
			}
			for _, l := range all {
				if l.EventExerciseID == eventExerciseID && l.CloseReason != "solved" && l.DesiredState != "Deleted" {
					if pinErr = eventLabRetentionRepo.New(txRepo).Select(txCtx, eventID, *stageID, l.ID, now); pinErr != nil {
						return EventExerciseView{}, pinErr
					}
				}
			}
		}
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, eventID, now); err != nil {
			return EventExerciseView{}, err
		}
	}
	// The tasks of the set now decay over another window.
	if err = u.announceScoreboardReloadIn(txCtx, txRepo, eventID, now); err != nil {
		return EventExerciseView{}, err
	}
	if err = unit.Save(); err != nil {
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to set the stage of the event exercise").Err()
	}
	if err = u.requestStageSyncs(ctx, eventID); err != nil {
		return EventExerciseView{}, err
	}
	return toEventExerciseView(moved), nil
}

func sameStageID(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// stageOfSet loads the stage a set belongs to, nil for a whole-event set.
func (u *EventUseCase) stageOfSet(ctx context.Context, repo *eventStageRepo.Repository, link eventExerciseModel.EventExercise) (*eventModel.Stage, error) {
	if link.StageID == nil {
		return nil, nil
	}
	stage, err := repo.Get(ctx, link.EventID, *link.StageID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event stage").Err()
	}
	return &stage, nil
}

// invalidateLeadPlan drops the cached workload of an event, so the next stand pass sees the new stage layout.
func (u *EventUseCase) invalidateLeadPlan(eventID uuid.UUID) {
	u.placement.mu.Lock()
	delete(u.placement.plans, eventID)
	u.placement.mu.Unlock()
}

// stageFacts is the short state of a stage as the event journal keeps it.
func stageFacts(s eventModel.Stage) eventJournalModel.Facts {
	facts := eventJournalModel.Facts{"opens_at": s.OpensAt.UTC(), "kind": int(s.Kind), "start_mode": int(s.StartMode), "keep_readable": s.KeepReadable, "rating_weight": s.RatingWeight}
	if s.ClosesAt != nil {
		facts["closes_at"] = s.ClosesAt.UTC()
	}
	return facts
}
