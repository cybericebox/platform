package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/backend/internal/model/eventJournal"
)

func (u *EventUseCase) GetEventScoringProfile(ctx context.Context, id uuid.UUID) (EventScoringProfileView, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventScoringProfileView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventScoringProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return scoringProfileView(e), nil
}

func (u *EventUseCase) UpdateEventScoringProfile(ctx context.Context, id uuid.UUID, in UpdateEventScoringProfileInput, by uuid.UUID) (EventScoringProfileView, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventScoringProfileView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventScoringProfileView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if err = eventModel.CheckExpectedVersion(ctx, e.UpdatedAt); err != nil {
		return EventScoringProfileView{}, err
	}
	if in.KeepMinPercent {
		in.Profile.MinPercent = e.ScoringProfile.MinPercent
	}
	in.Profile = in.Profile.Normalized()
	expected, now := e.UpdatedAt, time.Now()
	profileBefore, forcedBefore, bonusBefore := e.ScoringProfile, e.ForceEventScoring, e.FirstSolveBonus
	if err = e.UpdateScoringProfile(in.Profile, in.ForceEventScoring, by, now); err != nil {
		return EventScoringProfileView{}, err
	}
	if in.FirstSolveBonus != nil {
		if err = e.UpdateFirstSolveBonus(*in.FirstSolveBonus); err != nil {
			return EventScoringProfileView{}, err
		}
	}
	table := e.PointsByDifficulty
	if in.PointsByDifficulty != nil {
		if err = e.UpdatePointsTable(*in.PointsByDifficulty); err != nil {
			return EventScoringProfileView{}, err
		}
	}
	tableChanged := table != e.PointsByDifficulty
	// Points of a solve are kept with it: after the start a new table would give teams different points for one task.
	if tableChanged && e.Lifecycle.HasStarted(now) {
		return EventScoringProfileView{}, eventModel.ErrEventPointsTableLocked.Err()
	}
	var affected int64
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		var updateErr error
		if affected, updateErr = tx.events.UpdateScoringProfile(txCtx, e, expected); updateErr != nil {
			return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to update event scoring profile").Err()
		}
		if affected == 0 {
			return nil
		}
		if tableChanged {
			if _, updateErr = tx.eventChallenges.ApplyPointsTable(txCtx, id); updateErr != nil {
				return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to apply the points table").Err()
			}
		}
		// The bonus and the values of the tasks are part of every table: its readers load the results again.
		if e.FirstSolveBonus != bonusBefore || tableChanged {
			if err := tx.announceScoreboardReload(txCtx, id, now); err != nil {
				return err
			}
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: id, ActorID: by, Action: eventJournalModel.ActionScoringUpdated,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: id,
			Before: scoringFacts(profileBefore, forcedBefore, bonusBefore, table), After: scoringFacts(e.ScoringProfile, e.ForceEventScoring, e.FirstSolveBonus, e.PointsByDifficulty)})
	}); err != nil {
		return EventScoringProfileView{}, err
	}
	if affected == 0 {
		if _, err = u.events.GetByID(ctx, id); err != nil {
			return EventScoringProfileView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventScoringProfileView{}, eventModel.ErrEventModified.Err()
	}
	return scoringProfileView(e), nil
}

func scoringProfileView(e eventModel.Event) EventScoringProfileView {
	return EventScoringProfileView{Profile: e.ScoringProfile, ForceEventScoring: e.ForceEventScoring,
		FirstSolveBonus: e.FirstSolveBonus, PointsByDifficulty: e.PointsByDifficulty, UpdatedAt: e.UpdatedAt}
}

func scoringFacts(p eventModel.ScoringProfile, forced bool, bonus [3]int32, table eventModel.PointsTable) eventJournalModel.Facts {
	return eventJournalModel.Facts{"mode": int(p.Mode), "min_percent": int(p.MinPercent),
		"floor_percent": int(p.FloorAtPercent), "forced": forced,
		"bonus_first": int(bonus[0]), "bonus_second": int(bonus[1]), "bonus_third": int(bonus[2]),
		"points_elementary": int(table.Elementary), "points_trivial": int(table.Trivial), "points_easy": int(table.Easy),
		"points_medium": int(table.Medium), "points_hard": int(table.Hard), "points_insane": int(table.Insane)}
}
