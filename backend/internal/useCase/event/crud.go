package event

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labBindingRepo"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// fieldStatus is the column or filter field name of that table.
const fieldStatus = "status"

var maxUUID = uuid.Must(uuid.FromString("ffffffff-ffff-ffff-ffff-ffffffffffff"))
var cursorSentinelTime = time.Date(9999, 12, 31, 23, 59, 59, 0, time.UTC)

// MaxBulkEvents bounds one bulk request on events.
const MaxBulkEvents = 200

// CreateEvent persists a new platform event. Route gate: events.write.
func (u *EventUseCase) CreateEvent(ctx context.Context, in CreateEventInput) (EventView, error) {
	now := time.Now()
	e, err := eventModel.NewEvent(in.Tag, in.Name, in.AvailableFrom, in.ArchiveAt, in.CreatedBy, now)
	if err != nil {
		return EventView{}, err
	}
	if in.Registration != nil && !in.Registration.Valid() {
		return EventView{}, eventConfigModel.ErrRegistrationInvalid.Err()
	}
	var source eventModel.Event
	if in.CopyFromEventID != uuid.Nil {
		// Before anything of the source is read or counted: the copy shows it to whoever asked.
		may, err := mayCopyEvent(ctx, in.CopyFromEventID, in.CreatedBy)
		if err != nil {
			return EventView{}, err
		}
		if !may {
			return EventView{}, eventModel.ErrEventNotFound.Err()
		}
		if source, err = u.events.GetByID(ctx, in.CopyFromEventID); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return EventView{}, eventModel.ErrEventNotFound.Err()
			}
			return EventView{}, model.ErrPlatform.WithError(err).
				WithMessage("Failed to get the event to copy").
				Err()
		}
		if in.InfrastructureAllowed == nil {
			copyInfra := source.InfrastructureAllowed
			in.InfrastructureAllowed = &copyInfra
		}
	}
	allowed, err := u.creationInfrastructureAllowed(ctx, in.InfrastructureAllowed)
	if err != nil {
		return EventView{}, err
	}
	if in.CopyFromEventID != uuid.Nil && !allowed {
		// The copy would carry laboratory tasks the event cannot run.
		if infra, countErr := u.eventExercises.CountInfrastructure(
			ctx,
			in.CopyFromEventID,
		); countErr != nil {
			return EventView{}, model.ErrPlatform.WithError(countErr).
				WithMessage("Failed to count infrastructure exercises").
				Err()
		} else if infra > 0 {
			return EventView{}, eventModel.ErrEventInfrastructureUnavailable.Err()
		}
	}
	e.AllowInfrastructure(allowed)
	liveCount, err := u.events.CountOverlappingWithTag(ctx, e.Tag, e.AvailableFrom, e.ArchiveAt, uuid.Nil)
	if err != nil {
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check tag uniqueness").Err()
	}
	if liveCount > 0 {
		return EventView{}, eventModel.ErrEventExists.Err()
	}
	if u.uow == nil {
		return EventView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	if in.CopyFromEventID != uuid.Nil {
		if err = u.requireModulesForCopy(ctx, in.CopyFromEventID, in.CreatedBy); err != nil {
			return EventView{}, err
		}
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventView{}, err
	}
	defer unit.Restore()
	created, err := eventRepo.New(txRepo).Create(txCtx, e)
	if err != nil {
		return EventView{}, classifyEventWriteError(err, "create")
	}
	if _, err = eventConfigRepo.New(txRepo).Create(txCtx, eventConfigModel.NewEventConfig(created.ID, now)); err != nil {
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create event config").Err()
	}
	var ownVersions []exerciseModel.ExerciseVersion
	if in.CopyFromEventID != uuid.Nil {
		if ownVersions, err = u.copyEventContent(
			txCtx,
			txRepo,
			source,
			created,
			in.CreatedBy,
			now,
		); err != nil {
			return EventView{}, err
		}
	}
	// After the copy, which brings the source's settings: the type chosen here wins.
	if in.Registration != nil {
		if err = setCreatedRegistration(txCtx, txRepo, created.ID, *in.Registration, now); err != nil {
			return EventView{}, err
		}
	}
	// After the copy: the head named here wins over a moderator of the same name among the copied ones.
	var appointed AfterCommit
	head := in.HeadEmail
	if !in.HeadUserID.IsNil() {
		account, userErr := txRepo.GetUserByID(txCtx, in.HeadUserID)
		if repositoryTools.IsObjectNotFoundError(userErr) {
			return EventView{}, userModel.ErrUserNotFound.Err()
		}
		if userErr != nil {
			return EventView{}, model.ErrPlatform.WithError(userErr).WithMessage("Failed to read the chosen account").Err()
		}
		head = account.Email
	}
	if head != "" {
		if u.headAppointer == nil {
			return EventView{}, model.ErrPlatform.WithMessage("The appointment of the head is not configured").Err()
		}
		if appointed, err = u.headAppointer(txCtx, txRepo, created.ID, in.CreatedBy, head); err != nil {
			return EventView{}, err
		}
	}
	if err = unit.Save(); err != nil {
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to create event").Err()
	}
	// The event is saved: a follow-up that fails (a letter, the lab access) is done again by its own pass.
	if err = RunAfterCommit(ctx, appointed); err != nil {
		log.Warn().Err(err).Stringer("event_id", created.ID).Msg("The follow-up of the appointment of the head failed")
	}
	if in.CopyFromEventID != uuid.Nil {
		u.copyEventMedia(ctx, in.CopyFromEventID, created.ID, ownVersions)
	}
	return toEventView(created, now), nil
}

// setCreatedRegistration writes the type of an event being created into its settings.
func setCreatedRegistration(ctx context.Context, repo IRepository, eventID uuid.UUID, registration eventConfigModel.Registration, now time.Time) error {
	configs := eventConfigRepo.New(repo)
	config, err := configs.Get(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read event config").Err()
	}
	expected := config.UpdatedAt
	config.Registration, config.UpdatedAt = registration, now
	affected, err := configs.Update(ctx, config, expected)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to set the type of the event").Err()
	}
	if affected != 1 {
		return model.ErrPlatform.WithMessage("The type of the event was not set").Err()
	}
	return nil
}

// creationInfrastructureAllowed resolves the admin's infrastructure choice:
// omitted means «allowed when Laboratory is available»; an explicit request
// needs Laboratory now, because the flag can never be changed later.
func (u *EventUseCase) creationInfrastructureAllowed(ctx context.Context, requested *bool) (bool, error) {
	available := u.infrastructureCapability != nil && u.infrastructureCapability.RequireLaboratories(ctx) == nil
	if requested == nil {
		return available, nil
	}
	if *requested && !available {
		return false, eventModel.ErrEventInfrastructureUnavailable.Err()
	}
	return *requested, nil
}

// GetEvent returns the event by ID. Route gate: events.read.
func (u *EventUseCase) GetEvent(ctx context.Context, id uuid.UUID) (EventView, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	view := toEventView(e, time.Now())
	if counts, countErr := u.events.CountsOf(ctx, []uuid.UUID{id}); countErr == nil {
		c := counts[id]
		view.Counts = &EventCountsView{
			Participants: c.Participants,
			Teams:        c.Teams,
			StandsReady:  c.StandsReady,
			StandsTotal:  c.StandsTotal,
		}
	}
	if err = u.withHeads(ctx, []*EventView{&view}); err != nil {
		return EventView{}, err
	}
	return view, nil
}

// ResolveEventByTag resolves the live tenant event for a subdomain tag —
// the single non-archived event sharing the tag as of now. Consumed by the
// Origin-based tenant-resolution middleware (via its own adapter; this
// package must not import that delivery package). Not route-gated: it backs
// participant-facing tenant resolution, not an admin route.
func (u *EventUseCase) ResolveEventByTag(ctx context.Context, tag string, now time.Time) (EventTenantView, error) {
	row, err := u.events.ResolveSite(ctx, tag, now)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventTenantView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventTenantView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to resolve event by tag").Err()
	}
	return EventTenantView{EventID: row.ID, Tag: row.Tag, Public: row.Open && !row.Closed, Open: row.Open,
		AvailableFrom: row.AvailableFrom, ArchiveAt: row.ArchiveAt.Time}, nil
}

// ListEvents returns a keyset page filtered by search. Route gate: events.read.
func (u *EventUseCase) ListEvents(ctx context.Context, f ListEventsFilter) (EventsListResult, error) {
	res, err := u.listEvents(ctx, f)
	if err != nil {
		return res, err
	}
	views := make([]*EventView, len(res.Events))
	for i := range res.Events {
		views[i] = &res.Events[i]
	}
	return res, u.withHeads(ctx, views)
}

func (u *EventUseCase) listEvents(ctx context.Context, f ListEventsFilter) (EventsListResult, error) {
	now := time.Now()
	// only narrows the list to these events; nil: no narrowing.
	var only []uuid.UUID
	if f.CopySourceFor != uuid.Nil {
		ids, all, err := copySources(ctx, f.CopySourceFor)
		if err != nil {
			return EventsListResult{}, err
		}
		if !all {
			only = ids
		}
	}
	limit := f.PageSize
	if limit <= 0 || limit > pagination.MaxPageSize {
		limit = pagination.DefaultPageSize
	}
	if f.Page > 0 {
		sortBy := f.SortBy
		switch sortBy {
		case "tag",
			"name",
			fieldStatus,
			"availableFrom",
			"archiveAt",
			"updated",
			"start",
			"participants",
			"teams",
			"stands":
		default:
			sortBy = "created"
		}
		sortDir := f.SortDir
		if sortDir != "asc" {
			sortDir = "desc"
		}
		offset := (int64(f.Page) - 1) * int64(limit)
		if offset < 0 || offset > 2147483647 {
			return EventsListResult{}, model.ErrPlatform.WithMessage("Event page is out of range").Err()
		}
		params := eventRepo.PageParams{
			Search:           f.Search,
			Statuses:         f.Statuses,
			SortBy:           sortBy,
			SortDir:          sortDir,
			Now:              now,
			Limit:            int32(limit),
			Offset:           int32(offset),
			StartFrom:        f.StartFrom,
			StartTo:          f.StartTo,
			Infrastructure:   f.Infrastructure,
			NeedsReservation: f.NeedsReservation,
			Only:             only,
			OrganizerIDs:     f.OrganizerIDs,
		}
		rows, err := u.events.ListPage(ctx, params)
		if err != nil {
			return EventsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list events").Err()
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, e := range rows {
			ids = append(ids, e.ID)
		}
		counts, err := u.events.CountsOf(ctx, ids)
		if err != nil {
			return EventsListResult{}, model.ErrPlatform.WithError(err).
				WithMessage("Failed to count event participants").
				Err()
		}
		items := make([]EventView, 0, len(rows))
		for _, e := range rows {
			view := toEventView(e, now)
			c := counts[e.ID]
			view.Counts = &EventCountsView{
				Participants: c.Participants,
				Teams:        c.Teams,
				StandsReady:  c.StandsReady,
				StandsTotal:  c.StandsTotal,
			}
			items = append(items, view)
		}
		total, err := u.events.CountPage(ctx, params)
		if err != nil {
			return EventsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count events").Err()
		}
		return EventsListResult{Events: items, Total: total}, nil
	}
	curTs, curID := cursorSentinelTime, maxUUID
	if f.Cursor != uuid.Nil {
		if e, err := u.events.GetByID(ctx, f.Cursor); err == nil {
			curTs, curID = e.CreatedAt, e.ID
		}
	}
	events, err := u.events.ListCursor(ctx, eventRepo.ListParams{
		Search:          f.Search,
		CursorCreatedAt: curTs,
		CursorID:        curID,
		Limit:           int32(limit + 1),
		Only:            only,
	})
	if err != nil {
		return EventsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list events").Err()
	}
	hasMore := false
	if len(events) > limit {
		hasMore = true
		events = events[:limit]
	}
	items := make([]EventView, 0, len(events))
	for _, e := range events {
		items = append(items, toEventView(e, now))
	}
	next := uuid.Nil
	if hasMore && len(events) > 0 {
		next = events[len(events)-1].ID
	}
	total, err := u.events.Count(ctx, f.Search, only)
	if err != nil {
		return EventsListResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count events").Err()
	}
	return EventsListResult{Events: items, NextCursor: next, HasMore: hasMore, Total: total}, nil
}

// UpdateEvent updates tag/name/window via the canonical mutate path. Route
// gate: events.write.
func (u *EventUseCase) UpdateEvent(ctx context.Context, id uuid.UUID, in UpdateEventInput, updatedBy uuid.UUID) (EventView, error) {
	now := time.Now()
	// The domain (Event.UpdateEvent) trims the tag before persisting, so the
	// guard must normalize the same way — otherwise an untrimmed tag misses
	// the exact `tag = $1` match against the stored (trimmed) value and a
	// live-tag collision slips through.
	trimmedTag := strings.TrimSpace(in.Tag)
	liveCount, err := u.events.CountOverlappingWithTag(ctx, trimmedTag, in.AvailableFrom, in.ArchiveAt, id)
	if err != nil {
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to check tag uniqueness").Err()
	}
	if liveCount > 0 {
		return EventView{}, eventModel.ErrEventExists.Err()
	}
	e, err := u.mutateEvent(ctx, id, func(ev *eventModel.Event) error {
		return ev.UpdateEvent(in.Tag, in.Name, in.AvailableFrom, in.ArchiveAt, updatedBy, now)
	})
	if err != nil {
		return EventView{}, err
	}
	return toEventView(e, now), nil
}

// GetEventPublicName is scoped to event managers by the delivery gate.
func (u *EventUseCase) GetEventPublicName(ctx context.Context, id uuid.UUID) (string, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", eventModel.ErrEventNotFound.Err()
		}
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to get event name").Err()
	}
	return e.Name, nil
}

// UpdateEventPublicName changes only the participant-visible label.
func (u *EventUseCase) UpdateEventPublicName(ctx context.Context, id uuid.UUID, name string, updatedBy uuid.UUID) (string, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", eventModel.ErrEventNotFound.Err()
		}
		return "", model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if err = eventModel.CheckExpectedVersion(ctx, e.UpdatedAt); err != nil {
		return "", err
	}
	expected, previousName := e.UpdatedAt, e.Name
	if err = e.UpdatePublicName(name, updatedBy, time.Now()); err != nil {
		return "", err
	}
	var affected int64
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		var updateErr error
		if affected, updateErr = tx.events.UpdatePublicName(txCtx, e, expected); updateErr != nil {
			return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to update event name").Err()
		}
		if affected == 0 || previousName == e.Name {
			return nil
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: id, ActorID: updatedBy, Action: eventJournalModel.ActionEventRenamed,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: id,
			Before: eventJournalModel.Facts{"title": previousName}, After: eventJournalModel.Facts{"title": e.Name}})
	}); err != nil {
		return "", err
	}
	if affected == 0 {
		if _, err = u.events.GetByID(ctx, id); err != nil {
			return "", eventModel.ErrEventNotFound.Err()
		}
		return "", eventModel.ErrEventModified.Err()
	}
	return e.Name, nil
}

// inEventTx runs fn on the event repository of one transaction when a unit of work is configured, else directly.
func (u *EventUseCase) inEventTx(ctx context.Context, fn func(ctx context.Context, events *eventRepo.Repository) error) error {
	if u.uow == nil {
		return fn(ctx, u.events)
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = fn(txCtx, eventRepo.New(txRepo)); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the event change").Err()
	}
	return nil
}

// ArchiveEvent collapses the window end to now (early cancel). Route gate: events.write; keys: events.archive.
// What the archive overwrites (the window end and the lifecycle times) is kept in the same transaction, so
// RestoreEvent can bring the schedule back.
func (u *EventUseCase) ArchiveEvent(ctx context.Context, id uuid.UUID, updatedBy uuid.UUID) (EventView, error) {
	now := time.Now()
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if e.Status(now) == eventModel.EventArchivedStatus {
		return toEventView(e, now), nil
	}
	if err = eventModel.CheckExpectedVersion(ctx, e.UpdatedAt); err != nil {
		return EventView{}, err
	}
	expectedUpdatedAt, archiveAtBefore := e.UpdatedAt, e.ArchiveAt
	snapshot := e.SnapshotForArchive(now, updatedBy)
	e.Archive(now, updatedBy)
	err = u.inEventTx(ctx, func(txCtx context.Context, events *eventRepo.Repository) error {
		affected, archiveErr := events.Archive(txCtx, e, expectedUpdatedAt)
		if archiveErr != nil {
			return classifyEventWriteError(archiveErr, "archive")
		}
		if affected == 0 {
			if _, getErr := events.GetByID(txCtx, id); getErr != nil {
				return eventModel.ErrEventNotFound.Err()
			}
			return eventModel.ErrEventModified.Err()
		}
		if saveErr := events.SaveArchiveSnapshot(txCtx, snapshot); saveErr != nil {
			return model.ErrPlatform.WithError(saveErr).WithMessage("Failed to keep the event schedule before archiving").Err()
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: id, ActorID: updatedBy, Action: eventJournalModel.ActionEventArchived,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: id,
			Before: eventJournalModel.Facts{"archive_at": timeFact(&archiveAtBefore)}, After: eventJournalModel.Facts{"archive_at": timeFact(&e.ArchiveAt)}})
	})
	if err != nil {
		return EventView{}, err
	}
	return toEventView(e, now), nil
}

// RestoreResult is what RestoreEvent did: the event and what could not come back.
type RestoreResult struct {
	Event   EventView
	Outcome eventModel.RestoreOutcome
}

// RestoreEvent reopens an archived event with the times it had before the archive. An event archived before the
// snapshots were kept comes back without them (Outcome.TimesLost). Stands and reservations are not brought back.
// Route gate: events.write; keys: events.archived.update with events.archived.read.
func (u *EventUseCase) RestoreEvent(ctx context.Context, id uuid.UUID, updatedBy uuid.UUID) (RestoreResult, error) {
	now := time.Now()
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return RestoreResult{}, eventModel.ErrEventNotFound.Err()
		}
		return RestoreResult{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if e.Status(now) != eventModel.EventArchivedStatus {
		return RestoreResult{}, eventModel.ErrEventNotArchived.Err()
	}
	expectedUpdatedAt := e.UpdatedAt
	var outcome eventModel.RestoreOutcome
	err = u.inEventTx(ctx, func(txCtx context.Context, events *eventRepo.Repository) error {
		snapshot, snapErr := events.GetArchiveSnapshot(txCtx, id)
		if snapErr != nil {
			return model.ErrPlatform.WithError(snapErr).WithMessage("Failed to read the event schedule kept before archiving").Err()
		}
		outcome = e.Restore(snapshot, now, updatedBy)
		affected, restoreErr := events.Restore(txCtx, e, expectedUpdatedAt)
		if restoreErr != nil {
			return classifyEventWriteError(restoreErr, "restore")
		}
		if affected == 0 {
			if _, getErr := events.GetByID(txCtx, id); getErr != nil {
				return eventModel.ErrEventNotFound.Err()
			}
			return eventModel.ErrEventModified.Err()
		}
		if snapshot != nil {
			if delErr := events.DeleteArchiveSnapshot(txCtx, id); delErr != nil {
				return model.ErrPlatform.WithError(delErr).WithMessage("Failed to drop the kept event schedule").Err()
			}
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: id, ActorID: updatedBy, Action: eventJournalModel.ActionEventRestored,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: id,
			After: eventJournalModel.Facts{"times_restored": outcome.TimesRestored, "times_lost": outcome.TimesLost, "archive_at_restored": outcome.ArchiveAtRestored}})
	})
	if err != nil {
		return RestoreResult{}, err
	}
	return RestoreResult{Event: toEventView(e, now), Outcome: outcome}, nil
}

// DeleteEvent removes the platform event. The exercises it owns are archived
// in the same transaction (never deleted); the owner pointer is then nulled by
// the foreign key. Route gate: events.write; keys: events.delete.
//
// Two guards come first. An event that is published and has not finished (it is open to participants or running)
// is not deleted: it is finished or archived first (ErrEventDeleteWhilePublished). And confirmName must be the
// event's name as the admin panel shows it (ErrEventDeleteNameMismatch); the server compares, the form only asks.
func (u *EventUseCase) DeleteEvent(ctx context.Context, id uuid.UUID, confirmName string) error {
	e, getErr := u.events.GetByID(ctx, id)
	if getErr != nil {
		if repositoryTools.IsObjectNotFoundError(getErr) {
			return eventModel.ErrEventNotFound.Err()
		}
		return model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event").Err()
	}
	if !e.Deletable(time.Now()) {
		return eventModel.ErrEventDeleteWhilePublished.Err()
	}
	if strings.TrimSpace(confirmName) != e.DeleteConfirmationName() {
		return eventModel.ErrEventDeleteNameMismatch.Err()
	}
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	// The anonymous statistics of its tasks outlive the event: kept first, while every row they are made from is there.
	if u.statsKeeper != nil {
		if err = u.statsKeeper.KeepEvent(txCtx, txRepo, id); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to keep the event task statistics").Err()
		}
	}
	if err = exerciseRepo.New(txRepo).ArchiveOwnedBy(txCtx, id, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to archive event exercises").Err()
	}
	// Queue the teardown of every team LabGroup first, in the same transaction:
	// the request survives the event row, so a crash cannot orphan a stand.
	if _, err = labBindingRepo.New(txRepo).QueueEventCleanup(txCtx, id, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to queue event laboratory cleanup").Err()
	}
	affected, err := eventRepo.New(txRepo).Delete(txCtx, id)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete event").Err()
	}
	if affected == 0 {
		return eventModel.ErrEventNotFound.Err()
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to delete event").Err()
	}
	u.wakeLabCleanup(ctx)
	u.cancelEventNotices(ctx, id)
	return nil
}

// EventFacetFields are the fields of the events table that have a facet.
func EventFacetFields() []string { return []string{fieldStatus, "infrastructure", "organizer"} }

// EventFacets counts the events per value of one field under the other filters of the table (the field's own filter
// is ignored). Route gate: events.read.
func (u *EventUseCase) EventFacets(
	ctx context.Context,
	field string,
	f ListEventsFilter,
) (map[string]int64, error) {
	if !slices.Contains(EventFacetFields(), field) {
		return nil, eventModel.ErrEventLifecycleInvalid.WithMessage("Unknown facet field").Err()
	}
	switch field {
	case fieldStatus:
		f.Statuses = nil
	case "infrastructure":
		f.Infrastructure = ""
	case "organizer":
		f.OrganizerIDs = nil
	}
	counts, err := u.events.Facet(ctx, field, eventRepo.PageParams{
		Search:           f.Search,
		Statuses:         f.Statuses,
		Now:              time.Now(),
		StartFrom:        f.StartFrom,
		StartTo:          f.StartTo,
		OrganizerIDs:     f.OrganizerIDs,
		Infrastructure:   f.Infrastructure,
		NeedsReservation: f.NeedsReservation,
	})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to count the events per value").
			Err()
	}
	return counts, nil
}

// ListEventOrganizers lists everyone who manages at least one event (the organizer filter). Route gate: events.read.
func (u *EventUseCase) ListEventOrganizers(ctx context.Context) ([]eventRepo.Organizer, error) {
	out, err := u.events.Organizers(ctx)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list the organizers").
			Err()
	}
	return out, nil
}
