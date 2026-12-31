package event

import (
	"context"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	"slices"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// eventCopyQueries are the statements that copy an event's content into another event.
type eventCopyQueries interface {
	CopyEventSettings(ctx context.Context, arg postgres.CopyEventSettingsParams) error
	CopyEventConfig(ctx context.Context, arg postgres.CopyEventConfigParams) error
	CopyEventFreezeTime(ctx context.Context, arg postgres.CopyEventFreezeTimeParams) error
	CopyEventPages(ctx context.Context, arg postgres.CopyEventPagesParams) error
	CopyEventForms(ctx context.Context, arg postgres.CopyEventFormsParams) error
	CopyEventTeamFields(ctx context.Context, arg postgres.CopyEventTeamFieldsParams) error
	CopyEventPageGates(ctx context.Context, arg postgres.CopyEventPageGatesParams) error
	ListEventLiveScreens(ctx context.Context, eventID uuid.UUID) ([]postgres.EventLiveScreen, error)
	DeleteCopyTargetLiveScreens(ctx context.Context, eventID uuid.UUID) error
	CopyEventLiveScreen(ctx context.Context, arg postgres.CopyEventLiveScreenParams) error
	RepointCopiedPageScreen(ctx context.Context, arg postgres.RepointCopiedPageScreenParams) error
	CopyEventChallenge(ctx context.Context, arg postgres.CopyEventChallengeParams) error
	ListEventChallengePrerequisitePairs(
		ctx context.Context,
		eventID uuid.UUID,
	) ([]postgres.EventChallengePrerequisite, error)
	ListEventChallenges(
		ctx context.Context,
		eventExerciseID uuid.UUID,
	) ([]postgres.EventChallenge, error)
	CreateEventChallengePrerequisite(
		ctx context.Context,
		arg postgres.CreateEventChallengePrerequisiteParams,
	) error
}

// brandRefTypes are the media references an event carries: its logo, icon, preview picture and page images.
func brandRefTypes() []string {
	return []string{
		mediaModel.RefTypeEventLogo, mediaModel.RefTypeEventFavicon,
		mediaModel.RefTypeEventPreviewPicture, mediaModel.RefTypeEventContentImage,
	}
}

// copyEventContent fills the new event with the content of another one, inside the creation transaction: settings,
// theme and landing, pages with what they ask to agree with, the forms with their questions, the schedule (shifted by the difference of the availability starts), the managers and the
// task sets with their order, points, hint prices and prerequisites. No
// participant, team, invitation, result, stand, reservation or analytics comes along. The caller copies the media
// references after the commit.
func (u *EventUseCase) copyEventContent(
	ctx context.Context,
	repo IRepository,
	source, created eventModel.Event,
	by uuid.UUID,
	now time.Time,
) ([]exerciseModel.ExerciseVersion, error) {
	if err := repo.CopyEventSettings(
		ctx,
		postgres.CopyEventSettingsParams{NewEventID: created.ID, SourceEventID: source.ID},
	); err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy event settings").
			Err()
	}
	if err := repo.CopyEventConfig(
		ctx,
		postgres.CopyEventConfigParams{NewEventID: created.ID, SourceEventID: source.ID},
	); err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy event config").
			Err()
	}
	if err := repo.CopyEventPages(
		ctx,
		postgres.CopyEventPagesParams{NewEventID: created.ID, SourceEventID: source.ID, Now: now},
	); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy event pages").Err()
	}
	if err := copyEventScreens(ctx, repo, source.ID, created.ID, now); err != nil {
		return nil, err
	}
	if err := repo.CopyEventForms(ctx, postgres.CopyEventFormsParams{NewEventID: created.ID, SourceEventID: source.ID, Now: now}); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy the forms of the event").Err()
	}
	if err := repo.CopyEventTeamFields(ctx, postgres.CopyEventTeamFieldsParams{NewEventID: created.ID, SourceEventID: source.ID, Now: now}); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy the team fields of the event").Err()
	}
	if err := repo.CopyEventPageGates(ctx, postgres.CopyEventPageGatesParams{NewEventID: created.ID, SourceEventID: source.ID, Now: now,
		UpdatedBy: uuid.NullUUID{UUID: by, Valid: by != uuid.Nil}}); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy what the pages ask to agree with").Err()
	}
	parts, err := copyEventSchedule(ctx, repo, source, created, by, now)
	if err != nil {
		return nil, err
	}
	if err := copyEventManagers(ctx, repo, source.ID, created.ID, by, now); err != nil {
		return nil, err
	}
	return u.copyTaskSets(ctx, repo, source.ID, created.ID, by, now, created.AvailableFrom.Sub(source.AvailableFrom), parts)
}

// copyEventScreens gives the copy the screens of the source with the mark of what participants see, and points the
// results blocks of the copied pages at them. Screen links are not copied.
func copyEventScreens(ctx context.Context, repo IRepository, sourceID, createdID uuid.UUID, now time.Time) error {
	failed := func(err error) error {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to copy the live screens").Err()
	}
	screens, err := repo.ListEventLiveScreens(ctx, sourceID)
	if err != nil {
		return failed(err)
	}
	if err = repo.DeleteCopyTargetLiveScreens(ctx, createdID); err != nil {
		return failed(err)
	}
	for _, screen := range screens {
		id := uuid.Must(uuid.NewV7())
		if err = repo.CopyEventLiveScreen(ctx, postgres.CopyEventLiveScreenParams{NewID: id, NewEventID: createdID,
			SourceID: screen.ID, SourceEventID: sourceID, Now: now}); err != nil {
			return failed(err)
		}
		if err = repo.RepointCopiedPageScreen(ctx, postgres.RepointCopiedPageScreenParams{EventID: createdID, OldID: screen.ID.String(), NewID: id.String()}); err != nil {
			return failed(err)
		}
	}
	return nil
}

// copyEventSchedule gives the copy the schedule of the source moved by the distance between the two availability
// starts, so it keeps its place relative to the availability window, with the parts in their shape. The schedule is a
// plan: its publication is held until the organiser saves it. It returns which
// part of the copy stands for which part of the source. A shifted schedule the new window cannot hold is left out:
// the organizer sets the dates.
func copyEventSchedule(
	ctx context.Context,
	repo IRepository,
	source, created eventModel.Event,
	by uuid.UUID,
	now time.Time,
) (map[uuid.UUID]uuid.UUID, error) {
	lifecycle, ok := shiftedLifecycle(source, created, now)
	if !ok {
		return nil, nil
	}
	stages := eventStageRepo.New(repo)
	sourceParts, err := stages.List(ctx, source.ID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	shift := created.AvailableFrom.Sub(source.AvailableFrom)
	parts := make([]eventModel.Stage, 0, len(sourceParts))
	ids := make(map[uuid.UUID]uuid.UUID, len(sourceParts))
	for _, part := range sourceParts {
		next, copyErr := copiedPart(part, created.ID, shift, now)
		if copyErr != nil {
			return nil, copyErr
		}
		parts = append(parts, next)
		ids[part.ID] = next.ID
	}
	if len(parts) > 0 {
		if eventModel.ValidateStages(parts, lifecycle.PublishAt, lifecycle.WithdrawAt, created.ArchiveAt) != nil {
			return nil, nil
		}
		if lifecycle, err = lifecycle.WithParts(parts); err != nil {
			return nil, nil
		}
	}
	for _, part := range parts {
		if _, err = stages.Create(ctx, part); err != nil {
			return nil, classifyStageWriteError(err, "copy")
		}
		// The visibility of its own a part has is not set on creation.
		if part.SolvesVisibility != nil || part.ShowOwnPoints != nil || part.TeamDetail != nil {
			if _, err = stages.Update(ctx, part); err != nil {
				return nil, classifyStageWriteError(err, "copy")
			}
		}
	}
	// A fixed freeze time is a date of the schedule: it moves with it (a schedule left out resets it, the copy starts
	// counting back from its finish).
	if err = repo.CopyEventFreezeTime(ctx, postgres.CopyEventFreezeTimeParams{NewEventID: created.ID, SourceEventID: source.ID,
		ShiftSeconds: shift.Seconds()}); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy the freeze time").Err()
	}
	expected := created.UpdatedAt
	created.UpdateLifecycle(lifecycle, by, now)
	affected, err := eventRepo.New(repo).UpdateLifecycle(ctx, created, expected)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy event schedule").Err()
	}
	if affected == 0 {
		return nil, eventModel.ErrEventModified.Err()
	}
	if err = eventRepo.New(repo).HoldCopiedPublication(ctx, created.ID, now); err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to hold the publication of the copy").Err()
	}
	return ids, nil
}

// copiedPart is a part of the source as the copy starts with it: as it was planned (never as it was pressed or closed
// by hand), moved with the schedule, open to everybody because teams are not copied.
func copiedPart(part eventModel.Stage, eventID uuid.UUID, shift time.Duration, now time.Time) (eventModel.Stage, error) {
	opens, closes := part.OpensAt, part.ClosesAt
	if part.Pressed() {
		opens, closes = *part.PlannedOpensAt, part.PlannedClosesAt
	}
	if part.ClosedEarlyFrom != nil {
		closes = part.ClosedEarlyFrom
	}
	next, err := eventModel.NewStage(eventID, part.Name, opens.Add(shift), shifted(closes, shift), now)
	if err != nil {
		return eventModel.Stage{}, err
	}
	next.Kind, next.StartMode, next.CountdownSeconds = part.Kind, part.StartMode, part.CountdownSeconds
	next.KeepReadable, next.RatingWeight, next.LabRetentionMinutes = part.KeepReadable, part.RatingWeight, part.LabRetentionMinutes
	next.SolvesVisibility, next.ShowOwnPoints, next.TeamDetail = part.SolvesVisibility, part.ShowOwnPoints, part.TeamDetail
	return next, nil
}

// shiftedLifecycle is the source's schedule moved by the distance between the two availability starts; false when
// the source has none, the new window cannot hold the moved one, or the moved start has passed: a copy never starts
// by itself, so the organiser chooses the dates.
func shiftedLifecycle(source, created eventModel.Event, now time.Time) (eventModel.Lifecycle, bool) {
	if !source.Lifecycle.Configured {
		return eventModel.Lifecycle{}, false
	}
	shift := created.AvailableFrom.Sub(source.AvailableFrom)
	move := func(t *time.Time) *time.Time {
		if t == nil {
			return nil
		}
		moved := t.Add(shift)
		return &moved
	}
	// A copy starts as the source was planned, never as it was pressed: the press is the source's own.
	planStart, planFinish := source.Lifecycle.StartAt, source.Lifecycle.FinishAt
	if source.Lifecycle.Pressed() {
		planStart, planFinish = *source.Lifecycle.PlannedStartAt, source.Lifecycle.PlannedFinishAt
	}
	start, publish := planStart.Add(shift), source.Lifecycle.PublishAt.Add(shift)
	lifecycle, err := eventModel.NewLifecycle(
		source.Lifecycle.JoinPolicy, publish, start,
		move(planFinish), move(source.Lifecycle.WithdrawAt), nil,
	)
	lifecycle.StartMode, lifecycle.CountdownSeconds = source.Lifecycle.StartMode, source.Lifecycle.CountdownSeconds
	if source.Lifecycle.ReadyBy != nil && !source.Lifecycle.Pressed() {
		lifecycle.ReadyBy = move(source.Lifecycle.ReadyBy)
	}
	if err != nil || publish.Before(created.AvailableFrom) || !start.After(now) {
		return eventModel.Lifecycle{}, false
	}
	if !created.ArchiveAt.IsZero() && (!start.Before(created.ArchiveAt) ||
		(lifecycle.FinishAt != nil && lifecycle.FinishAt.After(created.ArchiveAt)) ||
		(lifecycle.WithdrawAt != nil && lifecycle.WithdrawAt.After(created.ArchiveAt))) {
		return eventModel.Lifecycle{}, false
	}
	return lifecycle, true
}

// copyEventManagers makes the source's moderators and observers the copy's too; its head is not copied: every event is
// given its head by name.
func copyEventManagers(
	ctx context.Context,
	repo IRepository,
	sourceID, newID, by uuid.UUID,
	now time.Time,
) error {
	managers := eventManagerRepo.New(repo)
	list, err := managers.List(ctx, sourceID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event managers").Err()
	}
	for _, manager := range list {
		if manager.UserID == by || manager.Role == eventManagerModel.RoleOwner {
			continue
		}
		copied, newErr := eventManagerModel.New(newID, manager.UserID, manager.Role, now)
		if newErr != nil {
			return newErr
		}
		if _, err = managers.Upsert(ctx, copied); err != nil {
			return model.ErrPlatform.WithError(err).
				WithMessage("Failed to copy event manager").
				Err()
		}
	}
	return nil
}

// requireModulesForCopy refuses to copy an event whose modules the caller may not add: copying connects every one of
// them, so it needs the use of each catalog module and the right to copy each module of the event itself. The
// refusal names those modules (eventExerciseModel.ContextModules), so the organiser knows whose author to ask.
func (u *EventUseCase) requireModulesForCopy(ctx context.Context, sourceID, by uuid.UUID) error {
	sets, err := u.eventExercises.List(ctx, sourceID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event exercises").Err()
	}
	var missing []string
	for _, set := range sets {
		if set.Status != eventExerciseModel.StatusActive {
			continue
		}
		module, err := u.exercises.GetByID(ctx, set.ExerciseID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
		}
		var held bool
		switch {
		case !module.IsEventScoped():
			held, err = u.exercises.UsableBy(ctx, module.ID, by, sourceID)
		default:
			// The event's own module goes with its flags and solution, so it needs the right to copy it; a copy of a
			// catalog module needs that right on the original too.
			held, err = rights.Can(ctx, by, rights.ModuleCopy, rights.Module(module.ID, sourceID))
			if err == nil && held && module.ForkedFromExerciseID.Valid {
				if held, err = rights.Can(ctx, by, rights.ModuleCopy, rights.Module(module.ForkedFromExerciseID.UUID, uuid.Nil)); err == nil && !held {
					// The module to ask for is the one the copy was made from.
					module, err = u.exercises.GetByID(ctx, module.ForkedFromExerciseID.UUID)
				}
			}
		}
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
		}
		if !held && !slices.Contains(missing, module.Name) {
			missing = append(missing, module.Name)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	slices.Sort(missing)
	return eventExerciseModel.ErrEventExerciseNotAvailable.WithPublicContext(eventExerciseModel.ContextModules, missing).Err()
}

// copyTaskSets copies the active sets of the source: the same catalog version, or, for a set the source event owns,
// the event's own exercise copied for the new event.
func (u *EventUseCase) copyTaskSets(
	ctx context.Context,
	repo IRepository,
	sourceID, newID, by uuid.UUID,
	now time.Time,
	shift time.Duration,
	parts map[uuid.UUID]uuid.UUID,
) ([]exerciseModel.ExerciseVersion, error) {
	var ownVersions []exerciseModel.ExerciseVersion
	sets, err := eventExerciseRepo.New(repo).List(ctx, sourceID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list event exercises").
			Err()
	}
	copied := map[uuid.UUID]uuid.UUID{}     // source challenge -> copied challenge
	copiedSets := map[uuid.UUID]uuid.UUID{} // source set -> copied set
	for _, set := range sets {
		if set.Status != eventExerciseModel.StatusActive {
			continue
		}
		var part uuid.UUID
		if set.StageID != nil {
			part = parts[*set.StageID]
		}
		own, copyErr := u.copySet(ctx, repo, set, newID, by, copied, copiedSets, now, shift, set.StageID != nil && part == uuid.Nil)
		if copyErr != nil {
			return nil, copyErr
		}
		// A set of a part goes to the same part of the copy.
		if part != uuid.Nil {
			if _, err = eventExerciseRepo.New(repo).SetStage(ctx, newID, copiedSets[set.ID], &part); err != nil {
				return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy the part of an event exercise").Err()
			}
		}
		if own != nil {
			ownVersions = append(ownVersions, *own)
		}
	}
	if err = copySetOrder(ctx, repo, sourceID, newID, copiedSets); err != nil {
		return nil, err
	}
	pairs, err := repo.ListEventChallengePrerequisitePairs(ctx, sourceID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list prerequisites").
			Err()
	}
	for _, pair := range pairs {
		challenge, hasChallenge := copied[pair.ChallengeID]
		prerequisite, hasPrerequisite := copied[pair.PrerequisiteChallengeID]
		if !hasChallenge || !hasPrerequisite {
			continue
		}
		if err = repo.CreateEventChallengePrerequisite(
			ctx,
			postgres.CreateEventChallengePrerequisiteParams{
				ChallengeID:             challenge,
				PrerequisiteChallengeID: prerequisite,
			},
		); err != nil {
			return nil, model.ErrPlatform.WithError(err).
				WithMessage("Failed to copy prerequisite").
				Err()
		}
	}
	return ownVersions, nil
}

// copySet copies one active set of the source: the attachment (the same version, or a new event-owned exercise
// for an exercise the source event owns, returned) and its board challenges.
func (u *EventUseCase) copySet(
	ctx context.Context,
	repo IRepository,
	set eventExerciseModel.EventExercise,
	newID, by uuid.UUID,
	copied, copiedSets map[uuid.UUID]uuid.UUID,
	now time.Time,
	shift time.Duration,
	lostPart bool,
) (*exerciseModel.ExerciseVersion, error) {
	exerciseID, versionID, own, err := u.copiedExercise(ctx, repo, set, newID, by, now)
	if err != nil {
		return nil, err
	}
	link, err := eventExerciseModel.New(
		newID,
		exerciseID,
		versionID,
		set.VariantMode,
		set.FixedVariantIndex,
		now,
		by,
	)
	if err != nil {
		return nil, err
	}
	stored, err := eventExerciseRepo.New(repo).Create(ctx, link)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy event exercise").
			Err()
	}
	if err = copyChallenges(ctx, repo, set.ID, stored.ID, copied, now); err != nil {
		return nil, err
	}
	copiedSets[set.ID] = stored.ID
	// The place of the big task: its order and the way it opens come along, an opening or closing time moves with the
	// schedule.
	if set.SortOrder != 0 || set.OpenMode != eventExerciseModel.OpenNotChosen || set.CloseAt != nil || set.CloseAfterSeconds != nil ||
		!set.ShownBeforeOpen || set.KeptAfterClose != nil {
		placement := eventExerciseModel.Placement{SortOrder: set.SortOrder, Showing: copiedShowing(set, shift, lostPart, now)}
		placement.ShownBeforeOpen, placement.KeptAfterClose = &set.ShownBeforeOpen, eventExerciseModel.OptionalBool{Set: true, Value: set.KeptAfterClose}
		if _, err = eventExerciseRepo.New(repo).SetPlacement(ctx, newID, stored.ID, placement); err != nil {
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to copy the place of a big task").Err()
		}
	}
	return own, nil
}

// copiedShowing is when the copied set shows. It never opens a set earlier than the source meant it: a set whose part
// was not copied would belong to the whole event and open at its start, and a fixed time that is past after the shift
// would open it at once. Such a set shows at no time until the organiser chooses, and the publication check names it.
func copiedShowing(set eventExerciseModel.EventExercise, shift time.Duration, lostPart bool, now time.Time) eventExerciseModel.Showing {
	openAt := shifted(set.OpenAt, shift)
	if lostPart || (set.OpenMode == eventExerciseModel.OpenAtTime && openAt != nil && !openAt.After(now)) {
		return eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenNotChosen}
	}
	return eventExerciseModel.Showing{OpenMode: set.OpenMode, OpenAt: openAt, OpenAfterSeconds: set.OpenAfterSeconds,
		CloseAt: shifted(set.CloseAt, shift), CloseAfterSeconds: set.CloseAfterSeconds}
}

func shifted(at *time.Time, shift time.Duration) *time.Time {
	if at == nil {
		return nil
	}
	moved := at.Add(shift)
	return &moved
}

// copySetOrder copies which big task comes after which, between the sets that were copied.
func copySetOrder(ctx context.Context, repo IRepository, sourceID, newID uuid.UUID, copiedSets map[uuid.UUID]uuid.UUID) error {
	sets := eventExerciseRepo.New(repo)
	edges, err := sets.After(ctx, sourceID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the order of the big tasks").Err()
	}
	for source, afters := range edges {
		target, copiedSet := copiedSets[source]
		if !copiedSet {
			continue
		}
		var mapped []uuid.UUID
		for _, other := range afters {
			if copiedOther, ok := copiedSets[other]; ok {
				mapped = append(mapped, copiedOther)
			}
		}
		if len(mapped) == 0 {
			continue
		}
		if err = sets.ReplaceAfter(ctx, newID, target, mapped); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to copy the order of the big tasks").Err()
		}
	}
	return nil
}

// copyChallenges copies the board challenges of one set into the copied set;
// copied maps every source challenge to its copy (for the prerequisites).
func copyChallenges(
	ctx context.Context,
	repo IRepository,
	sourceSet, newSet uuid.UUID,
	copied map[uuid.UUID]uuid.UUID,
	now time.Time,
) error {
	challenges, err := repo.ListEventChallenges(ctx, sourceSet)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event challenges").Err()
	}
	for _, challenge := range challenges {
		newChallenge := uuid.Must(uuid.NewV7())
		if err = repo.CopyEventChallenge(ctx, postgres.CopyEventChallengeParams{
			NewID:              newChallenge,
			NewEventExerciseID: newSet,
			Now:                now,
			SourceID:           challenge.ID,
		}); err != nil {
			return model.ErrPlatform.WithError(err).
				WithMessage("Failed to copy event challenge").
				Err()
		}
		copied[challenge.ID] = newChallenge
	}
	return nil
}

// copiedExercise returns the exercise and version the copied set pins: the same ones for a catalog exercise, a new
// event-owned copy (same texts and content, new ids) for an exercise the source event owns.
func (u *EventUseCase) copiedExercise(
	ctx context.Context,
	repo IRepository,
	set eventExerciseModel.EventExercise,
	newEventID, by uuid.UUID,
	now time.Time,
) (uuid.UUID, uuid.UUID, *exerciseModel.ExerciseVersion, error) {
	exercises := exerciseRepo.New(repo)
	source, err := exercises.GetByID(ctx, set.ExerciseID)
	if err != nil {
		return uuid.Nil, uuid.Nil, nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to get exercise").
			Err()
	}
	if !source.IsEventScoped() {
		return set.ExerciseID, set.ExerciseVersionID, nil, nil
	}
	pinned, err := exercises.GetVersion(ctx, set.ExerciseVersionID)
	if err != nil {
		return uuid.Nil, uuid.Nil, nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to get pinned version").
			Err()
	}
	own, err := exerciseModel.NewEventExercise(
		source.Name,
		source.Description,
		source.Tags,
		newEventID,
		by,
		now,
	)
	if err != nil {
		return uuid.Nil, uuid.Nil, nil, err
	}
	own.ForkedFromExerciseID, own.ForkedFromVersionID = source.ForkedFromExerciseID, source.ForkedFromVersionID
	created, err := exercises.Create(ctx, own)
	if err != nil {
		return uuid.Nil, uuid.Nil, nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy event exercise").
			Err()
	}
	version := exerciseModel.ExerciseVersion{
		ID: uuid.Must(
			uuid.NewV7(),
		),
		ExerciseID:      created.ID,
		Status:          exerciseModel.VersionStatusPublished,
		Name:            created.Name,
		Description:     created.Description,
		Tags:            created.Tags,
		AdminNote:       pinned.AdminNote,
		Narrative:       pinned.Narrative,
		ExpectedMinutes: pinned.ExpectedMinutes,
		Sources:         pinned.Sources,
		Variants:        pinned.Variants,
		CreatedAt:       now,
		CreatedBy:       uuid.NullUUID{UUID: by, Valid: by != uuid.Nil},
		PublishedAt:     &now,
	}
	if _, err = exercises.InsertImportedVersion(ctx, version); err != nil {
		return uuid.Nil, uuid.Nil, nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy exercise version").
			Err()
	}
	if err = exercises.SetImportedPointers(
		ctx,
		created.ID,
		uuid.NullUUID{},
		uuid.NullUUID{UUID: version.ID, Valid: true},
	); err != nil {
		return uuid.Nil, uuid.Nil, nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to copy exercise version").
			Err()
	}
	return created.ID, version.ID, &version, nil
}

// copyEventMedia gives the copy the same logo, icon, preview picture and page images as the source: the files are
// shared, each event holding its own reference. A failure is logged and never undoes the copy.
func (u *EventUseCase) copyEventMedia(
	ctx context.Context,
	sourceID, newID uuid.UUID,
	versions []exerciseModel.ExerciseVersion,
) {
	if u.brandMedia == nil {
		return
	}
	for _, refType := range brandRefTypes() {
		ids, err := u.brandMedia.GetReferences(ctx, refType, sourceID)
		if err != nil || len(ids) == 0 {
			if err != nil {
				log.Warn().
					Err(err).
					Str("ref_type", refType).
					Msg("event copy: media references were not read")
			}
			continue
		}
		if err = u.brandMedia.ReplaceReferences(ctx, refType, newID, ids); err != nil {
			log.Warn().
				Err(err).
				Str("ref_type", refType).
				Msg("event copy: media references were not copied")
		}
	}
	for _, version := range versions {
		if err := u.brandMedia.ReplaceReferences(
			ctx,
			mediaModel.RefTypeExerciseVersion,
			version.ID,
			version.FileIDs(),
		); err != nil {
			log.Warn().
				Err(err).
				Stringer("version_id", version.ID).
				Msg("event copy: task files were not referenced")
		}
	}
}
