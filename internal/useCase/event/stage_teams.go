package event

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
)

// Who takes part in a part: everybody, or the teams the organizer chose. The choice is manual; "everybody who took part" in
// another part is a way to fill the list, not a rule that stays: the list is the list.

// StageTeamView is a chosen team of a part.
type StageTeamView struct {
	TeamID  uuid.UUID
	Name    string
	AddedAt time.Time
	AddedBy *uuid.UUID
	Reason  string
}

// StageTeamsView is who takes part in a part.
type StageTeamsView struct {
	Mode eventModel.ParticipantsMode
	// Teams is the chosen list (empty while Mode is everybody).
	Teams []StageTeamView
	// Count is how many teams the part includes now (every team for Mode everybody).
	Count int
}

// SetStageTeamsInput chooses the teams of a part; Mode everybody ignores TeamIDs and clears the list.
type SetStageTeamsInput struct {
	Mode    eventModel.ParticipantsMode
	TeamIDs []uuid.UUID
	Reason  string
}

// CopyStageTeamsInput fills the list of a part from another part: the teams that took part in it (sent an answer to one of
// its tasks), or every team it includes.
type CopyStageTeamsInput struct {
	FromPartID   uuid.UUID
	TookPartOnly bool
}

func (u *EventUseCase) stageTeamsView(ctx context.Context, repo *eventStageRepo.Repository, eventID uuid.UUID, stage eventModel.Stage) (StageTeamsView, error) {
	view := StageTeamsView{Mode: stage.ParticipantsMode, Teams: []StageTeamView{}}
	chosen, err := repo.Teams(ctx, eventID, stage.ID)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of a part").Err()
	}
	for _, c := range chosen {
		view.Teams = append(view.Teams, StageTeamView{TeamID: c.ID, Name: c.Name, AddedAt: c.AddedAt, AddedBy: c.AddedBy, Reason: c.Reason})
	}
	in, err := repo.TeamsIn(ctx, eventID, stage.ID)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to count the teams of a part").Err()
	}
	view.Count = len(in)
	return view, nil
}

// GetStageTeams is who takes part in a part.
func (u *EventUseCase) GetStageTeams(ctx context.Context, eventID, stageID uuid.UUID) (StageTeamsView, error) {
	repo := u.stages
	stage, err := repo.Get(ctx, eventID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return StageTeamsView{}, eventModel.ErrEventStageNotFound.Err()
		}
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	return u.stageTeamsView(ctx, repo, eventID, stage)
}

// SetStageTeams chooses who takes part in a part. A closed part keeps its list (its history); the lab access follows at once.
func (u *EventUseCase) SetStageTeams(ctx context.Context, eventID, stageID uuid.UUID, in SetStageTeamsInput, by uuid.UUID) (StageTeamsView, error) {
	return u.writeStageTeams(ctx, eventID, stageID, by, func(_ context.Context, _ *eventStageRepo.Repository) (eventModel.ParticipantsMode, []uuid.UUID, string, error) {
		if in.Mode != eventModel.ParticipantsEverybody && in.Mode != eventModel.ParticipantsChosen {
			return 0, nil, "", eventModel.ErrEventStageInvalid.Err()
		}
		if in.Mode == eventModel.ParticipantsEverybody {
			return in.Mode, nil, "", nil
		}
		return in.Mode, in.TeamIDs, in.Reason, nil
	})
}

// CopyStageTeams fills the list of a part from another part and makes the part's participants the chosen teams.
func (u *EventUseCase) CopyStageTeams(ctx context.Context, eventID, stageID uuid.UUID, in CopyStageTeamsInput, by uuid.UUID) (StageTeamsView, error) {
	if in.FromPartID == stageID {
		return StageTeamsView{}, eventModel.ErrEventStageInvalid.Err()
	}
	return u.writeStageTeams(ctx, eventID, stageID, by, func(ctx context.Context, repo *eventStageRepo.Repository) (eventModel.ParticipantsMode, []uuid.UUID, string, error) {
		if _, err := repo.Get(ctx, eventID, in.FromPartID); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return 0, nil, "", eventModel.ErrEventStageNotFound.Err()
			}
			return 0, nil, "", model.ErrPlatform.WithError(err).WithMessage("Failed to get the source part").Err()
		}
		var teams []eventStageRepo.TeamRef
		var err error
		reason := "everybody the part includes"
		if in.TookPartOnly {
			teams, err = repo.TookPart(ctx, eventID, in.FromPartID)
			reason = "took part in the previous part"
		} else {
			teams, err = repo.TeamsIn(ctx, eventID, in.FromPartID)
		}
		if err != nil {
			return 0, nil, "", model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of the source part").Err()
		}
		ids := make([]uuid.UUID, 0, len(teams))
		for _, t := range teams {
			ids = append(ids, t.ID)
		}
		return eventModel.ParticipantsChosen, ids, reason, nil
	})
}

func (u *EventUseCase) writeStageTeams(ctx context.Context, eventID, stageID, by uuid.UUID,
	choose func(context.Context, *eventStageRepo.Repository) (eventModel.ParticipantsMode, []uuid.UUID, string, error),
) (StageTeamsView, error) {
	if u.uow == nil {
		return StageTeamsView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return StageTeamsView{}, err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, eventID); err != nil {
			return StageTeamsView{}, err
		}
	}
	repo := eventStageRepo.New(txRepo)
	stage, err := repo.Get(txCtx, eventID, stageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return StageTeamsView{}, eventModel.ErrEventStageNotFound.Err()
		}
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	if stage.State(now) == eventModel.StageClosed {
		return StageTeamsView{}, eventModel.ErrEventStageClosedLocked.Err()
	}
	mode, teams, reason, err := choose(txCtx, repo)
	if err != nil {
		return StageTeamsView{}, err
	}
	teams = slices.Compact(slices.SortedFunc(slices.Values(teams), func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) }))
	if err = repo.ReplaceTeams(txCtx, eventID, stageID, mode, teams, by, reason, now); err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to write the teams of a part").Err()
	}
	stage.ParticipantsMode = mode
	view, err := u.stageTeamsView(txCtx, repo, eventID, stage)
	if err != nil {
		return StageTeamsView{}, err
	}
	if err = unit.Save(); err != nil {
		return StageTeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the teams of a part").Err()
	}
	// who may reach the machines changed: the lab access follows now, not at the next boundary
	if err = u.requestStageSyncs(context.WithoutCancel(ctx), eventID); err != nil {
		return StageTeamsView{}, err
	}
	return view, nil
}
