package event

import (
	"context"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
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
	if err = u.checkDecayHasEnd(ctx, u.stages, id, in.Profile); err != nil {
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
	// Points are computed from the solves when they are read: any change of the profile moves results at once.
	scoringChanged := tableChanged || e.ScoringProfile != profileBefore || e.ForceEventScoring != forcedBefore || e.FirstSolveBonus != bonusBefore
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
		// Readers of the results load them again.
		if scoringChanged {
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
		"points_elementary": int(table.Elementary), "points_easy": int(table.Easy),
		"points_medium": int(table.Medium), "points_hard": int(table.Hard), "points_expert": int(table.Expert)}
}

// checkTaskDecayHasEnd refuses to leave the last part without an end while a task is scored by time on its own. The
// event's own way is checked by ScoringProfile.ValidateParts; a forced one leaves no task its own.
func checkTaskDecayHasEnd(ctx context.Context, repo IRepository, e eventModel.Event, parts []eventModel.Stage) error {
	if e.ForceEventScoring || !eventModel.LastPartOpen(parts) {
		return nil
	}
	uses, err := eventChallengeRepo.New(repo).UsesTimeDecay(ctx, e.ID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the scoring of the tasks").Err()
	}
	if uses {
		return eventModel.ErrEventScoringNeedsPartEnd.Err()
	}
	return nil
}

// checkDecayHasEnd refuses time decay while the last part has no end. Only that mode needs the parts read.
func (u *EventUseCase) checkDecayHasEnd(ctx context.Context, parts interface {
	List(context.Context, uuid.UUID) ([]eventModel.Stage, error)
}, eventID uuid.UUID, profile eventModel.ScoringProfile) error {
	if profile.Mode != eventModel.ScoringTimeDecay {
		return nil
	}
	stages, err := parts.List(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	return profile.ValidateParts(stages)
}
