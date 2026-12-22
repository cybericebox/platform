package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/cybericebox/backend/internal/delivery/repository/mailRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
	signalModel "github.com/cybericebox/backend/internal/model/signal"
	signalUseCase "github.com/cybericebox/backend/internal/useCase/signal"
)

// resultsNotice is when the notice about the results was sent (nil: not) and how many people it reaches.
func (u *EventUseCase) resultsNotice(ctx context.Context, eventID uuid.UUID) (*time.Time, int, error) {
	var sentAt *time.Time
	row, err := u.repo.GetResultsNotice(ctx, eventID)
	switch {
	case err == nil:
		if row.ResultsNoticeSentAt.Valid {
			sentAt = &row.ResultsNoticeSentAt.Time
		}
	case !errors.Is(err, pgx.ErrNoRows):
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to read the results notice").Err()
	}
	recipients, err := signalUseCase.CountNoticeRecipients(ctx, u.repo, eventID, signalModel.TypeParticipantEventResultsPublished)
	if err != nil {
		return nil, 0, model.ErrPlatform.WithError(err).WithMessage("Failed to count the recipients of the results notice").Err()
	}
	return sentAt, recipients, nil
}

// SendResultsNotice sends participant.event.results_published, once per event. It is allowed only after the effective
// finish and while participants see the results: not hidden, not frozen. A second call changes nothing. The mark, the
// entry of the log and the signal in the outbox are one transaction. A finish moved later afterwards keeps the mark: the
// notice is not sent again.
func (u *EventUseCase) SendResultsNotice(ctx context.Context, eventID, by uuid.UUID) (ResultsSettingsView, error) {
	cfg, err := u.configs.Get(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ResultsSettingsView{}, eventConfigModel.ErrEventConfigNotFound.Err()
		}
		return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if err = eventModel.CheckExpectedVersion(ctx, cfg.UpdatedAt); err != nil {
		return ResultsSettingsView{}, err
	}
	sentAt, _, err := u.resultsNotice(ctx, eventID)
	if err != nil {
		return ResultsSettingsView{}, err
	}
	if sentAt != nil {
		return u.resultsSettingsView(ctx, cfg)
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ResultsSettingsView{}, eventModel.ErrEventNotFound.Err()
		}
		return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	now := time.Now().UTC()
	switch status := e.Lifecycle.Status(now); {
	case status == eventModel.LifecycleWithdrawn:
		return ResultsSettingsView{}, eventConfigModel.ErrResultsNoticeHidden.Err()
	case status != eventModel.LifecycleFinished:
		return ResultsSettingsView{}, eventConfigModel.ErrResultsNoticeNotFinished.Err()
	case cfg.ScoreboardVisibility == eventConfigModel.VisibilityHidden:
		return ResultsSettingsView{}, eventConfigModel.ErrResultsNoticeHidden.Err()
	case cfg.Results.FreezeActive(e.Lifecycle.EffectiveFinishAt(), now):
		return ResultsSettingsView{}, eventConfigModel.ErrResultsNoticeFrozen.Err()
	}
	if u.uow == nil || u.signalPublishers == nil {
		return ResultsSettingsView{}, model.ErrPlatform.WithMessage("Event signals are not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return ResultsSettingsView{}, err
	}
	defer unit.Restore()
	first, err := mailRepo.New(txRepo).MarkResultsNoticeSent(txCtx, eventID, by, now)
	if err != nil {
		return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record the results notice").Err()
	}
	if first {
		publisher := u.signalPublishers(txRepo)
		if publisher == nil {
			return ResultsSettingsView{}, model.ErrPlatform.WithMessage("Event signals are not configured").Err()
		}
		payload := signalModel.EventNoticePayload{ScopeEventID: e.ID, EventTag: e.Tag, EventName: e.Name, EventURL: u.eventURL(e.Tag)}
		if err = publisher.Publish(txCtx, signalModel.TypeParticipantEventResultsPublished, &payload); err != nil {
			return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to publish the results notice").Err()
		}
		if err = u.journalEntry(context.WithValue(txCtx, unitRepoKey{}, txRepo), eventJournalModel.Entry{EventID: eventID, ActorID: by,
			Action: eventJournalModel.ActionResultsNoticeSent, ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID}); err != nil {
			return ResultsSettingsView{}, err
		}
		if err = unit.Save(); err != nil {
			return ResultsSettingsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to send the results notice").Err()
		}
	}
	return u.resultsSettingsView(ctx, cfg)
}
