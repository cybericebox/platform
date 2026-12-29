package event

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// A publication by schedule respects what the preparation checklist requires. The gate runs with the minute pass of the event
// notices and after a save of the schedule: it looks a little ahead, so that the hold stands before the moment.
const publicationGateLead = 2 * time.Minute

// The required things an event may miss, as the preparation checklist names its steps.
const (
	MissingParticipation     = "participation"
	MissingModules           = "challenges_none"
	MissingModuleLabs        = "challenges_blocked"
	MissingHiddenTasks       = "challenges_hidden"
	MissingShowing           = "challenges_not_shown"
	MissingAgreementText     = "agreement_empty"
	MissingReservation       = "resources"
	MissingLaboratoryServing = "stands"
	MissingCopyCheck         = "copy_unchecked"
	MissingMainPage          = "landing_missing"
)

// publicationMissing lists what keeps the event from being published. The steps and their order are those of the
// organisers' checklist (event/src/components/event/manage/setup/setupModel.ts); advice and optional steps are not here.
func (u *EventUseCase) publicationMissing(ctx context.Context, e eventModel.Event) ([]string, error) {
	missing := []string{}
	if e.Lifecycle.PublishUnchecked {
		missing = append(missing, MissingCopyCheck)
	}
	config, err := u.configs.Get(ctx, e.ID)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil {
		missing = append(missing, MissingParticipation)
	}
	if config.Participation != nil && config.Registration != eventConfigModel.RegistrationClose {
		has, hasErr := u.hasMainPage(ctx, e.ID)
		if hasErr != nil {
			return nil, hasErr
		}
		if !has {
			missing = append(missing, MissingMainPage)
		}
	}
	rows, err := u.eventExercises.Details(ctx, e.ID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event exercises").Err()
	}
	active := make(map[uuid.UUID]int)
	for i, row := range rows {
		if row.EventExercise.Status == eventExerciseModel.StatusActive {
			active[row.EventExercise.ID] = i
		}
	}
	// A module that never shows: nobody chose its showing, or it comes after such a module.
	var never func(i int, seen map[uuid.UUID]bool) bool
	never = func(i int, seen map[uuid.UUID]bool) bool {
		if rows[i].EventExercise.OpenMode == eventExerciseModel.OpenNotChosen {
			return true
		}
		for _, id := range rows[i].AfterIDs {
			next, ok := active[id]
			if !ok || seen[id] {
				continue
			}
			seen[id] = true
			if never(next, seen) {
				return true
			}
		}
		return false
	}
	blocked, infrastructure, unshown := false, false, false
	hidden := 0
	for id, i := range active {
		row := rows[i]
		infrastructure = infrastructure || row.Infrastructure
		blocked = blocked || row.Infrastructure && !e.InfrastructureAllowed
		hidden += max(0, int(row.ChallengeCount)-int(row.PublishedCount))
		unshown = unshown || never(i, map[uuid.UUID]bool{id: true})
	}
	switch {
	case blocked:
		missing = append(missing, MissingModuleLabs)
	case len(active) == 0:
		missing = append(missing, MissingModules)
	case hidden > 0:
		missing = append(missing, MissingHiddenTasks)
	case unshown:
		missing = append(missing, MissingShowing)
	}
	if e.InfrastructureAllowed && infrastructure {
		if holder, ok := u.resourceGate.(reservationHolder); ok {
			reserved, holdErr := holder.HasEventReservation(ctx, e.ID)
			if holdErr != nil {
				return nil, model.ErrPlatform.WithError(holdErr).WithMessage("Failed to read the reservation").Err()
			}
			if !reserved {
				missing = append(missing, MissingReservation)
			}
		}
	}
	if e.InfrastructureAllowed {
		plan, planErr := u.eventInfrastructurePlan(ctx, e.ID)
		if planErr != nil {
			return nil, planErr
		}
		if plan.HasDynamicLabs && !plan.CanStart {
			missing = append(missing, MissingLaboratoryServing)
		}
	}
	empty, err := u.asksToAgreeWithNothing(ctx, e.ID)
	if err != nil {
		return nil, err
	}
	if empty {
		missing = append(missing, MissingAgreementText)
	}
	return missing, nil
}

// asksToAgreeWithNothing says that a page asks participants to agree and they would see no text on it: it was never
// published, or its published document has no block.
func (u *EventUseCase) asksToAgreeWithNothing(ctx context.Context, eventID uuid.UUID) (bool, error) {
	gates, err := u.pageGates.List(ctx, eventID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to list page gates").Err()
	}
	if len(gates) == 0 {
		return false, nil
	}
	pages, err := u.content.List(ctx, eventID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to list event pages").Err()
	}
	for _, page := range pages {
		if gate, found := gates[page.ID]; found && gate.Active() && (page.PublishedAt == nil || len(page.Document.Blocks) == 0) {
			return true, nil
		}
	}
	return false, nil
}

// passPublicationGate holds or releases the publications that are due.
func (u *EventUseCase) passPublicationGate(ctx context.Context, now time.Time) error {
	if u.uow == nil {
		return nil
	}
	ids, err := u.events.PublicationCandidates(ctx, now, now.Add(publicationGateLead))
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list events due for publication").Err()
	}
	var errs []error
	for _, id := range ids {
		errs = append(errs, u.gatePublication(ctx, id, now))
	}
	return errors.Join(errs...)
}

// gatePublication decides the hold of one event that is not published yet. A publication further ahead than the lead is
// not held: it is looked at when it comes near.
func (u *EventUseCase) gatePublication(ctx context.Context, eventID uuid.UUID, now time.Time) error {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if !e.Lifecycle.Configured {
		return nil
	}
	missing := []string{}
	// An unchecked copy stays held however far ahead its publication is.
	if e.Lifecycle.PublishUnchecked || !e.Lifecycle.PublishAt.After(now.Add(publicationGateLead)) {
		if missing, err = u.publicationMissing(ctx, e); err != nil {
			return err
		}
	}
	return u.holdPublication(ctx, e, missing, now)
}

// holdPublication writes the hold and, when it starts, tells the organisers what is missing, in one transaction.
func (u *EventUseCase) holdPublication(ctx context.Context, e eventModel.Event, missing []string, now time.Time) error {
	held := len(missing) > 0
	if held == e.Lifecycle.PublishHeld {
		return nil
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	flipped, err := eventRepo.New(txRepo).SetPublicationHold(txCtx, e.ID, held, now)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to write the publication hold").Err()
	}
	if !flipped {
		return nil
	}
	// A use case wired without notifications (the seeder) holds without telling.
	if held && u.signalPublishers != nil {
		kind := signalModel.TypeEventPublicationHeld
		organisers, listErr := txRepo.ListEventRightHolderUserIDs(txCtx, postgres.ListEventRightHolderUserIDsParams{
			EventID: e.ID, RightKey: string(inboxModel.EventStaffRight(string(kind))),
		})
		if listErr != nil {
			return model.ErrPlatform.WithError(listErr).WithMessage("Failed to list the organisers").Err()
		}
		names := make([]string, 0, len(missing))
		for _, code := range missing {
			names = append(names, usertext.PublicationMissing[code])
		}
		publisher := u.signalPublishers(txRepo)
		for _, organiser := range organisers {
			if err = publisher.Publish(txCtx, kind, &signalModel.EventPublicationHeldPayload{
				ScopeEventID: e.ID, SubjectUserID: organiser, EventTag: e.Tag, EventName: e.Name,
				ManageURL: u.eventURL(e.Tag) + "manage/setup", PublishAt: kyivTime(e.Lifecycle.PublishAt), Missing: strings.Join(names, ", "),
			}); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to publish the publication notice").Err()
			}
		}
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the publication hold").Err()
	}
	u.afterRunChange(ctx, e.ID)
	return nil
}

// gateAfterSchedule looks at a save that asks for a publication now or within the lead, or moves a held one; false: there
// was nothing to look at. The save has happened: a failure is logged and the next pass repeats the look.
func (u *EventUseCase) gateAfterSchedule(ctx context.Context, eventID uuid.UUID, before eventModel.Lifecycle, publishAt time.Time) bool {
	now := time.Now()
	if u.uow == nil || u.noPublicationGate || before.Published(now) || (!before.PublishHeld && publishAt.After(now.Add(publicationGateLead))) {
		return false
	}
	if err := u.gatePublication(context.WithoutCancel(ctx), eventID, now); err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("publication gate: the schedule is saved, the look is repeated later")
	}
	return true
}
